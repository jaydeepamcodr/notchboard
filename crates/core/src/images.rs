use std::io::Cursor;

use image::{DynamicImage, ImageFormat};

pub const THUMB_W: u32 = 240;
pub const ICON_PX: u32 = 64;
pub const MAX_SIDE: u32 = 4000;
pub const MAX_BYTES: usize = 10 * 1024 * 1024;

pub struct Processed {
    pub png: Vec<u8>,
    pub thumb: Vec<u8>,
    pub width: u32,
    pub height: u32,
}

fn encode_png(img: &DynamicImage) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    img.write_to(&mut Cursor::new(&mut out), ImageFormat::Png).ok()?;
    Some(out)
}

/// Decode clipboard image bytes (PNG/TIFF), downscale if needed, and make a thumbnail.
pub fn process(bytes: &[u8], keep_original: bool) -> Option<Processed> {
    let img = image::load_from_memory(bytes).ok()?;
    let (w, h) = (img.width(), img.height());
    let too_big = w > MAX_SIDE || h > MAX_SIDE || bytes.len() > MAX_BYTES;
    let full = if too_big && !keep_original { img.resize(MAX_SIDE, MAX_SIDE, image::imageops::FilterType::Lanczos3) } else { img.clone() };
    let png = encode_png(&full)?;
    let thumb = encode_png(&img.thumbnail(THUMB_W, THUMB_W * 2))?;
    Some(Processed { png, thumb, width: w, height: h })
}

const IMAGE_FILES: [&str; 8] = ["png", "jpg", "jpeg", "heic", "tiff", "tif", "gif", "webp"];

pub fn is_image_name(name: &str) -> bool {
    name.rsplit_once('.').is_some_and(|(_, ext)| IMAGE_FILES.contains(&ext.to_lowercase().as_str()))
}

/// Small square PNG for app icons.
pub fn icon_png(bytes: &[u8]) -> Option<Vec<u8>> {
    let img = image::load_from_memory(bytes).ok()?;
    encode_png(&img.thumbnail(ICON_PX, ICON_PX))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(w: u32, h: u32) -> Vec<u8> {
        let img = DynamicImage::new_rgba8(w, h);
        encode_png(&img).unwrap()
    }

    #[test]
    fn thumbnail_is_small() {
        let p = process(&sample(1200, 800), false).unwrap();
        assert_eq!((p.width, p.height), (1200, 800));
        let t = image::load_from_memory(&p.thumb).unwrap();
        assert!(t.width() <= THUMB_W);
    }

    #[test]
    fn huge_images_are_downscaled_unless_kept() {
        let big = sample(5000, 100);
        let p = process(&big, false).unwrap();
        assert_eq!(image::load_from_memory(&p.png).unwrap().width(), MAX_SIDE);
        let p = process(&big, true).unwrap();
        assert_eq!(image::load_from_memory(&p.png).unwrap().width(), 5000);
    }

    #[test]
    fn garbage_is_rejected() {
        assert!(process(b"not an image", false).is_none());
    }
}
