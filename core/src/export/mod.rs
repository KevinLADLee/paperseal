mod overlay;
mod raster;

use crate::{layout, Mark, Page};
use anyhow::{anyhow, ensure, Context, Result};
use lopdf::{Document, Object};
use serde::Deserialize;

pub fn export(
    source: &[u8],
    pages: &[Page],
    marks: &[Mark],
    assets: &[Vec<u8>],
) -> Result<Vec<u8>> {
    export_copy(
        source,
        pages,
        marks,
        assets,
        &OutputOptions::default(),
        None,
    )
}

#[derive(Default, Deserialize)]
#[serde(default)]
pub struct OutputOptions {
    pub input_password: String,
    pub new_password: Option<String>, // None keeps the input's protection; empty explicitly removes it.
}

pub fn export_copy(
    source: &[u8],
    pages: &[Page],
    marks: &[Mark],
    assets: &[Vec<u8>],
    options: &OutputOptions,
    raster: Option<&[Vec<u8>]>,
) -> Result<Vec<u8>> {
    let placements = layout(pages, marks)?;
    ensure!(!placements.is_empty(), "请先放置印章或签字图片");
    let mut doc = Document::load_mem_with_options(
        source,
        lopdf::LoadOptions::with_password(&options.input_password),
    )
    .context("无法读取 PDF，请检查密码和文件")?;
    ensure!(!doc.is_encrypted(), "PDF 密码错误或加密方式不受支持");
    let ids: Vec<_> = doc.get_pages().into_values().collect();
    ensure!(
        ids.len() == pages.len(),
        "预览页数与源文件不一致，请重新打开"
    );
    let protection = doc.encryption_state.take();
    if let Some(jpegs) = raster {
        let file_id = doc.trailer.get(b"ID").ok().cloned();
        let mut flat = raster::raster_document(pages, jpegs)?;
        if doc.version == "2.0" {
            flat.version = doc.version.clone();
        }
        if let Some(id) = file_id {
            flat.trailer.set("ID", id);
        }
        doc = flat;
    } else {
        overlay::apply_overlays(&mut doc, &ids, pages, marks, assets, placements)?;
    }
    finish(doc, protection, options)
}

fn numbers(values: &[f64]) -> Vec<Object> {
    values.iter().map(|v| Object::Real(*v as f32)).collect()
}

fn finish(
    mut doc: Document,
    original: Option<lopdf::EncryptionState>,
    options: &OutputOptions,
) -> Result<Vec<u8>> {
    use lopdf::{
        encryption::crypt_filters::{Aes256CryptFilter, CryptFilter},
        EncryptionState, EncryptionVersion, Permissions,
    };
    use std::{collections::BTreeMap, sync::Arc};
    let protection = match &options.new_password {
        None => original,
        Some(password) if password.is_empty() => None,
        Some(password) => {
            ensure!(password.len() <= 127, "PDF 密码最多 127 个 UTF-8 字节");
            let mut key = [0u8; 32];
            getrandom::fill(&mut key).map_err(|_| anyhow!("无法生成加密密钥"))?;
            let filter: Arc<dyn CryptFilter> = Arc::new(Aes256CryptFilter);
            doc.version = "2.0".into();
            if !doc.trailer.has(b"ID") {
                let mut id = [0u8; 16];
                getrandom::fill(&mut id).map_err(|_| anyhow!("无法生成文件标识"))?;
                let id = Object::String(id.to_vec(), lopdf::StringFormat::Hexadecimal);
                doc.trailer.set("ID", vec![id.clone(), id]);
            }
            Some(EncryptionState::try_from(EncryptionVersion::V5 {
                encrypt_metadata: true,
                crypt_filters: BTreeMap::from([(b"StdCF".to_vec(), filter)]),
                file_encryption_key: &key,
                stream_filter: b"StdCF".to_vec(),
                string_filter: b"StdCF".to_vec(),
                owner_password: password,
                user_password: password,
                permissions: original
                    .as_ref()
                    .map(|p| p.permissions())
                    .unwrap_or(Permissions::all()),
            })?)
        }
    };
    if let Some(state) = protection {
        doc.encrypt(&state)?;
    }
    let mut bytes = Vec::new();
    doc.save_to(&mut bytes)?;
    Ok(bytes)
}
