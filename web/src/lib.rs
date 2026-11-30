use js_sys::{Array, Uint8Array};
use seal_core::{Mark, OutputOptions, Page};
use serde::Deserialize;
use wasm_bindgen::prelude::*;

#[derive(Deserialize)]
struct Layout {
    pages: Vec<Page>,
    marks: Vec<Mark>,
}

fn error(e: impl std::fmt::Display) -> JsError {
    JsError::new(&e.to_string())
}

#[wasm_bindgen]
pub fn plan(layout: &str) -> Result<String, JsError> {
    let Layout { pages, marks } = serde_json::from_str(layout).map_err(error)?;
    let placements = seal_core::layout(&pages, &marks).map_err(error)?;
    serde_json::to_string(&placements).map_err(error)
}

fn bytes(items: Array) -> Vec<Vec<u8>> {
    items
        .iter()
        .map(|item| Uint8Array::new(&item).to_vec())
        .collect()
}

#[wasm_bindgen]
pub fn export_copy(
    source: &[u8],
    layout: &str,
    options: &str,
    assets: Array,
    raster: Option<Array>,
) -> Result<Vec<u8>, JsError> {
    let Layout { pages, marks } = serde_json::from_str(layout).map_err(error)?;
    let options: OutputOptions = serde_json::from_str(options).map_err(error)?;
    let raster = raster.map(bytes);
    seal_core::export_copy(
        source,
        &pages,
        &marks,
        &bytes(assets),
        &options,
        raster.as_deref(),
    )
    .map_err(error)
}
