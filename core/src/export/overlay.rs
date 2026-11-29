use super::numbers;
use crate::{Mark, Page, Placement};
use anyhow::{anyhow, bail, ensure, Context, Result};
use flate2::{write::ZlibEncoder, Compression};
use lopdf::{
    content::{Content, Operation},
    dictionary, Dictionary, Document, Object, ObjectId, Stream,
};
use std::{collections::HashMap, io::Write};

fn compressed(bytes: &[u8]) -> Result<Vec<u8>> {
    let mut z = ZlibEncoder::new(Vec::new(), Compression::fast());
    z.write_all(bytes)?;
    Ok(z.finish()?)
}

fn add_image(doc: &mut Document, bytes: &[u8]) -> Result<(ObjectId, f64)> {
    let image = image::load_from_memory(bytes)
        .context("无法读取印章图片")?
        .to_rgba8();
    let (w, h) = image.dimensions();
    let mut rgb = Vec::new();
    let mut alpha = Vec::new();
    for px in image.pixels() {
        rgb.extend_from_slice(&px.0[..3]);
        alpha.push(px.0[3]);
    }
    let mut info = dictionary! { "Type"=>"XObject", "Subtype"=>"Image", "Width"=>i64::from(w),
    "Height"=>i64::from(h), "BitsPerComponent"=>8, "Filter"=>"FlateDecode", "ColorSpace"=>"DeviceGray" };
    if alpha.iter().any(|&v| v != 255) {
        let mask = doc.add_object(Stream::new(info.clone(), compressed(&alpha)?));
        info.set("SMask", mask);
    }
    info.set("ColorSpace", "DeviceRGB");
    Ok((
        doc.add_object(Stream::new(info, compressed(&rgb)?)),
        w as f64 / h as f64,
    ))
}

fn resources(doc: &Document, mut id: ObjectId) -> Result<Dictionary> {
    let mut seen = std::collections::HashSet::new();
    while seen.insert(id) {
        let dict = doc.get_dictionary(id)?;
        if let Ok(res) = dict.get(b"Resources") {
            return Ok(doc.dereference(res)?.1.as_dict()?.clone());
        }
        match dict.get(b"Parent") {
            Ok(parent) => id = parent.as_reference()?,
            Err(_) => return Ok(Dictionary::new()),
        }
    }
    bail!("PDF 页面树包含循环引用")
}

pub(super) fn apply_overlays(
    doc: &mut Document,
    ids: &[ObjectId],
    pages: &[Page],
    marks: &[Mark],
    assets: &[Vec<u8>],
    placements: Vec<Placement>,
) -> Result<()> {
    let mut images = HashMap::new();
    for m in marks {
        if let std::collections::hash_map::Entry::Vacant(slot) = images.entry(m.asset) {
            slot.insert(add_image(
                doc,
                assets.get(m.asset).context("印章素材缺失")?,
            )?);
        }
        ensure!(
            (images[&m.asset].1 / m.aspect - 1.0).abs() < 0.001,
            "印章预览尺寸与原图不一致"
        );
    }
    let mut per_page = vec![Vec::new(); pages.len()];
    for item in placements {
        per_page[item.page].push(item);
    }
    for (index, items) in per_page.iter().enumerate().filter(|(_, v)| !v.is_empty()) {
        let id = ids[index];
        let mut res = resources(doc, id)?;
        let mut objects = match res.get(b"XObject") {
            Ok(v) => doc.dereference(v)?.1.as_dict()?.clone(),
            Err(_) => Dictionary::new(),
        };
        let [a, b, c, d, e, f] = pages[index].transform;
        let det = a * d - b * c;
        ensure!(det.is_finite() && det.abs() > 1e-12, "PDF 页面变换无效");
        let inverse = [
            d / det,
            -b / det,
            -c / det,
            a / det,
            (c * f - d * e) / det,
            (b * e - a * f) / det,
        ];
        let mut ops = vec![Operation::new("Q", vec![])]; // Restore state saved before the original streams.
        for p in items {
            let asset = marks[p.mark].asset;
            let mut name = format!("Paperseal{asset}");
            while objects.has(name.as_bytes()) {
                name.push('_');
            }
            objects.set(name.as_bytes(), images[&asset].0);
            let fraction = p.end - p.start;
            let (width, height, left, top) = if p.vertical_slice {
                let height = p.height / fraction;
                (p.width, height, p.x, p.y - height * p.start)
            } else {
                let width = p.width / fraction;
                (width, p.height, p.x - width * p.start, p.y)
            };
            ops.extend([
                Operation::new("q", vec![]),
                Operation::new("cm", numbers(&inverse)),
                Operation::new("re", numbers(&[p.x, p.y, p.width, p.height])),
                Operation::new("W", vec![]),
                Operation::new("n", vec![]),
                Operation::new(
                    "cm",
                    numbers(&[width, 0.0, 0.0, -height, left, top + height]),
                ),
                Operation::new("Do", vec![Object::Name(name.into_bytes())]),
                Operation::new("Q", vec![]),
            ]);
        }
        res.set("XObject", objects);
        let mut streams = vec![Object::Reference(
            doc.add_object(Stream::new(Dictionary::new(), b"q\n".to_vec())),
        )];
        if let Ok(original) = doc.get_dictionary(id)?.get(b"Contents") {
            match doc.dereference(original)?.1 {
                Object::Array(array) => streams.extend(array.clone()),
                Object::Stream(_) => streams.push(original.clone()),
                Object::Null => (),
                _ => return Err(anyhow!("第 {} 页内容流无效", index + 1)),
            }
        }
        let overlay = doc.add_object(Stream::new(
            Dictionary::new(),
            Content { operations: ops }.encode()?,
        ));
        streams.push(overlay.into());
        let page = doc.get_dictionary_mut(id)?;
        page.set("Resources", res);
        page.set("Contents", streams);
    }
    Ok(())
}
