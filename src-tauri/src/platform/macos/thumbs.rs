use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::rc::autoreleasepool;
use objc2::AnyThread;
use objc2_app_kit::{NSBitmapImageFileType, NSBitmapImageRep};
use objc2_foundation::{NSDictionary, NSError, NSSize, NSString, NSURL};
use objc2_quick_look_thumbnailing::{
    QLThumbnailGenerationRequest, QLThumbnailGenerationRequestRepresentationTypes as Types, QLThumbnailGenerator, QLThumbnailRepresentation,
    QLThumbnailRepresentationType,
};

/// The picture Finder shows for a file, as PNG, and whether it is only the file type's icon. Don't call it on the main thread.
pub fn file_thumbnail(path: &str, size: f64) -> Option<(Vec<u8>, bool)> {
    let (tx, rx) = mpsc::channel();
    autoreleasepool(|_| unsafe {
        let request = QLThumbnailGenerationRequest::initWithFileAtURL_size_scale_representationTypes(
            QLThumbnailGenerationRequest::alloc(),
            &NSURL::fileURLWithPath(&NSString::from_str(path)),
            NSSize { width: size, height: size },
            1.0,
            Types::Icon | Types::Thumbnail,
        );
        let done = RcBlock::new(move |rep: *mut QLThumbnailRepresentation, _: *mut NSError| {
            let found = rep.as_ref().and_then(|rep| {
                let bitmap = NSBitmapImageRep::initWithCGImage(NSBitmapImageRep::alloc(), &rep.CGImage());
                let png = bitmap.representationUsingType_properties(NSBitmapImageFileType::PNG, &NSDictionary::new())?;
                Some((png.to_vec(), rep.r#type() == QLThumbnailRepresentationType::Icon))
            });
            let _ = tx.send(found);
        });
        QLThumbnailGenerator::sharedGenerator().generateBestRepresentationForRequest_completionHandler(&request, &done);
    });
    rx.recv_timeout(Duration::from_secs(8)).ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::file_thumbnail;

    #[test]
    fn files_get_a_picture() {
        let icon = concat!(env!("CARGO_MANIFEST_DIR"), "/icons/128x128.png");
        let (png, is_icon) = file_thumbnail(icon, 200.0).unwrap();
        assert!(!is_icon && png.starts_with(b"\x89PNG"));
        assert!(file_thumbnail(env!("CARGO_MANIFEST_DIR"), 200.0).unwrap().1);
        assert!(file_thumbnail("/nope/missing.png", 200.0).is_none_or(|(_, icon)| icon));
    }

    /// NOTCHBOARD_THUMB_IN=a.pdf:b.html NOTCHBOARD_THUMB_OUT=/dir cargo test -p notchboard thumbs -- --ignored
    #[test]
    #[ignore]
    fn writes_thumbnails() {
        let out = std::env::var("NOTCHBOARD_THUMB_OUT").unwrap();
        for (i, f) in std::env::var("NOTCHBOARD_THUMB_IN").unwrap().split(':').enumerate() {
            let (png, icon) = file_thumbnail(f, 640.0).unwrap();
            println!("{f}: icon={icon} {} bytes", png.len());
            std::fs::write(format!("{out}/thumb{i}.png"), png).unwrap();
        }
    }
}
