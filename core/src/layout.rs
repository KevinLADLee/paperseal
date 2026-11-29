use anyhow::{ensure, Result};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;

// Display coordinates are physical PDF points, measured from the visible top left.
// PDF.js supplies the scale-one viewport (including CropBox, Rotate and UserUnit).
#[derive(Clone, Deserialize)]
pub struct Page {
    pub width: f64,
    pub height: f64,
    pub transform: [f64; 6],
}

#[derive(Clone, Deserialize)]
pub struct Mark {
    pub asset: usize,
    pub page: usize, // zero based
    pub seam: bool,
    pub x: f64, // fraction of available travel after subtracting the mark's size
    pub y: f64,
    pub mm: f64,
    pub aspect: f64,
    #[serde(flatten)]
    pub settings: LayoutSettings,
}

#[derive(Clone, Copy, Default, Deserialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Edge {
    Left,
    #[default]
    Right,
    Top,
    Bottom,
}

#[derive(Clone, Deserialize)]
#[serde(default)]
pub struct LayoutSettings {
    pub targets: Option<Vec<usize>>,
    pub edge: Edge,
    pub limit: usize,
    pub scale: f64,
    pub positions: HashMap<String, [f64; 2]>,
}
impl Default for LayoutSettings {
    fn default() -> Self {
        Self {
            targets: None,
            edge: Edge::Right,
            limit: 8,
            scale: 1.,
            positions: HashMap::new(),
        }
    }
}

#[derive(Clone, Serialize)]
pub struct Placement {
    pub mark: usize,
    pub page: usize,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    pub start: f64,
    pub end: f64,
    pub vertical_slice: bool,
    pub group: usize,
    // Along-edge distance between the two stamp positions, in PDF points.
    pub lane_step: f64,
}

fn validated_target_pages(mark: &Mark, page_count: usize) -> Result<Vec<usize>> {
    ensure!(
        mark.page < page_count
            && (1.0..=300.0).contains(&mark.mm)
            && mark.aspect.is_finite()
            && mark.aspect > 0.0,
        "印章尺寸或页码无效"
    );
    ensure!(
        (0.0..=1.0).contains(&mark.x) && (0.0..=1.0).contains(&mark.y),
        "印章位置超出页面"
    );
    ensure!(!mark.seam || page_count >= 2, "骑缝章至少需要两页");
    let settings = &mark.settings;
    let targets = settings.targets.clone().unwrap_or_else(|| {
        if mark.seam {
            (0..page_count).collect()
        } else {
            vec![mark.page]
        }
    });
    ensure!(
        !targets.is_empty()
            && targets.iter().all(|&n| n < page_count)
            && targets.windows(2).all(|w| w[0] < w[1]),
        "页码必须在文档范围内且不重复"
    );
    ensure!(!mark.seam || targets.len() >= 2, "骑缝章至少需要两个目标页");
    ensure!(
        settings.limit >= 2 && settings.scale.is_finite() && settings.scale > 0.,
        "分割数或印章比例无效"
    );
    Ok(targets)
}

// The first page receives one third of the seal. The remaining pages share the rest.
fn slice_boundary(index: usize, page_count: usize) -> f64 {
    match index {
        0 => 0.0,
        i if i == page_count => 1.0,
        i => 1.0 / 3.0 + (i - 1) as f64 * (2.0 / 3.0) / (page_count - 1) as f64,
    }
}

pub fn layout(pages: &[Page], marks: &[Mark]) -> Result<Vec<Placement>> {
    ensure!(!pages.is_empty(), "PDF 没有可用页面");
    for page in pages {
        ensure!(
            page.width.is_finite()
                && page.width > 0.0
                && page.height.is_finite()
                && page.height > 0.0,
            "PDF 页面尺寸无效"
        );
    }
    let mut placements = Vec::new();
    for (mark_index, mark) in marks.iter().enumerate() {
        let targets = validated_target_pages(mark, pages.len())?;
        let settings = &mark.settings;
        let full_width = mark.mm * 72.0 / 25.4 * settings.scale;
        // Partition the gaps between consecutive target pages. Neighbouring groups
        // share the page at their boundary, including for odd/even or custom targets.
        let gaps = targets.len() - 1;
        let groups = if mark.seam {
            gaps.div_ceil(settings.limit - 1)
        } else {
            1
        };
        for group in 0..groups {
            let first = group * gaps / groups;
            let last = (group + 1) * gaps / groups;
            let count = last - first + 1;
            for (index, &page_index) in targets[first..=last].iter().enumerate() {
                let page = &pages[page_index];
                let (start, end) = if mark.seam {
                    (
                        slice_boundary(index, count),
                        slice_boundary(index + 1, count),
                    )
                } else {
                    (0.0, 1.0)
                };
                let vertical_slice = mark.seam && matches!(settings.edge, Edge::Top | Edge::Bottom);
                let width = if vertical_slice {
                    full_width
                } else {
                    full_width * (end - start)
                };
                let height =
                    full_width / mark.aspect * if vertical_slice { end - start } else { 1. };
                let [mut x, mut y] = settings
                    .positions
                    .get(&page_index.to_string())
                    .copied()
                    .unwrap_or([mark.x, mark.y]);
                if mark.seam {
                    match settings.edge {
                        Edge::Left => x = 0.,
                        Edge::Right => x = 1.,
                        Edge::Top => y = 0.,
                        Edge::Bottom => y = 1.,
                    }
                }
                ensure!(
                    (0.0..=1.0).contains(&x) && (0.0..=1.0).contains(&y),
                    "页内位置超出范围"
                );
                ensure!(
                    width <= page.width && height <= page.height,
                    "印章超过第 {} 页，请减小宽度",
                    page_index + 1
                );
                let (extent, travel) = if vertical_slice {
                    (width, page.width - width)
                } else {
                    (height, page.height - height)
                };
                let lane_step = if groups > 1 {
                    let shared =
                        (index == 0 && group > 0) || (index + 1 == count && group + 1 < groups);
                    ensure!(
                        !shared || travel >= extent,
                        "第 {} 页的页边放不下两段交接章，请减小印章尺寸或更换页边",
                        page_index + 1
                    );
                    (extent + 2.0 * 72.0 / 25.4).min(travel)
                } else {
                    0.0
                };
                let (mut left, mut top) = ((page.width - width) * x, (page.height - height) * y);
                if groups > 1 {
                    let offset = (group % 2) as f64 * lane_step;
                    if vertical_slice {
                        left = offset + x * (travel - lane_step);
                    } else {
                        top = offset + y * (travel - lane_step);
                    }
                }
                placements.push(Placement {
                    mark: mark_index,
                    page: page_index,
                    x: left,
                    y: top,
                    width,
                    height,
                    start,
                    end,
                    vertical_slice,
                    group,
                    lane_step,
                });
            }
        }
    }
    Ok(placements)
}
