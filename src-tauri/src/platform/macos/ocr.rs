use objc2::rc::autoreleasepool;
use objc2::AnyThread;
use objc2_foundation::{NSArray, NSData, NSDictionary};
use objc2_vision::{VNImageRequestHandler, VNRecognizeTextRequest, VNRequest, VNRequestTextRecognitionLevel};

/// Read the text in an image with Apple's on-device recognition. Takes a moment: don't call it on the main thread.
pub fn recognize_text(image: &[u8]) -> Result<String, String> {
    autoreleasepool(|_| unsafe {
        let request = VNRecognizeTextRequest::new();
        request.setRecognitionLevel(VNRequestTextRecognitionLevel::Accurate);
        request.setUsesLanguageCorrection(true);
        request.setAutomaticallyDetectsLanguage(true);
        let handler = VNImageRequestHandler::initWithData_options(
            VNImageRequestHandler::alloc(),
            &NSData::with_bytes(image),
            &NSDictionary::new(),
        );
        let base: &VNRequest = &request;
        handler
            .performRequests_error(&NSArray::from_slice(&[base]))
            .map_err(|e| e.localizedDescription().to_string())?;
        let lines: Vec<String> = request
            .results()
            .map(|r| r.iter().filter_map(|o| o.topCandidates(1).firstObject().map(|t| t.string().to_string())).collect())
            .unwrap_or_default();
        Ok(lines.join("\n"))
    })
}

#[cfg(test)]
mod tests {
    /// NOTCHBOARD_OCR_IMAGE=/path/to.png cargo test -p notchboard ocr -- --ignored --nocapture
    #[test]
    #[ignore]
    fn reads_text() {
        let png = std::fs::read(std::env::var("NOTCHBOARD_OCR_IMAGE").unwrap()).unwrap();
        println!("OCR:{}", super::recognize_text(&png).unwrap());
    }
}
