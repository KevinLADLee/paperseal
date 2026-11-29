use super::numbers;
use crate::Page;
use anyhow::{ensure, Result};
use lopdf::{
    content::{Content, Operation},
    dictionary, Dictionary, Document, Object, Stream,
};

pub(super) fn raster_document(pages: &[Page], jpegs: &[Vec<u8>]) -> Result<Document> {
    ensure!(jpegs.len() == pages.len(), "图片页数量不符");
    let mut doc = Document::with_version("1.7");
    let parent = doc.new_object_id();
    let mut kids = Vec::<Object>::new();
    for (page, jpeg) in pages.iter().zip(jpegs) {
        let (w, h) =
            image::ImageReader::with_format(std::io::Cursor::new(jpeg), image::ImageFormat::Jpeg)
                .into_dimensions()?;
        let image = doc.add_object(Stream::new(
            dictionary! {
                "Type" => "XObject",
                "Subtype" => "Image",
                "ColorSpace" => "DeviceRGB",
                "BitsPerComponent" => 8,
                "Filter" => "DCTDecode",
                "Width" => i64::from(w),
                "Height" => i64::from(h),
            },
            jpeg.clone(),
        ));
        let content = Content {
            operations: vec![
                Operation::new("cm", numbers(&[page.width, 0., 0., page.height, 0., 0.])),
                Operation::new("Do", vec![Object::Name(b"PageImage".to_vec())]),
            ],
        };
        let contents = doc.add_object(Stream::new(Dictionary::new(), content.encode()?));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => parent,
            "MediaBox" => numbers(&[0., 0., page.width, page.height]),
            "Resources" => dictionary! { "XObject" => dictionary! { "PageImage" => image } },
            "Contents" => contents,
        });
        kids.push(page_id.into());
    }
    doc.objects.insert(
        parent,
        dictionary! {"Type"=>"Pages","Count"=>kids.len() as i64,"Kids"=>kids}.into(),
    );
    let root = doc.add_object(dictionary! {"Type"=>"Catalog","Pages"=>parent});
    doc.trailer.set("Root", root);
    Ok(doc)
}
