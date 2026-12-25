use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Kind {
    Text,
    Link,
    Image,
    File,
    Color,
    Code,
    Note,
    Task,
    /// Text the user keeps for reuse ("Saved replies"). Never part of the copy history.
    Reply,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ImageInfo {
    pub width: u32,
    pub height: u32,
    pub bytes: usize,
}

/// What the platform layer read from the clipboard for one change.
#[derive(Debug, Clone, Default)]
pub struct RawClip {
    pub types: Vec<String>,
    pub text: Option<String>,
    pub url: Option<String>,
    pub files: Vec<String>,
    pub image: Option<ImageInfo>,
    pub source_bundle: Option<String>,
    pub source_name: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ConfirmKind {
    Text,
    Link,
    Image,
    File,
    Color,
    Code,
    Note,
    Task,
    Sensitive,
    Cleared,
    Warning,
}

impl From<Kind> for ConfirmKind {
    fn from(k: Kind) -> Self {
        match k {
            Kind::Text => ConfirmKind::Text,
            Kind::Link => ConfirmKind::Link,
            Kind::Image => ConfirmKind::Image,
            Kind::File => ConfirmKind::File,
            Kind::Color => ConfirmKind::Color,
            Kind::Code => ConfirmKind::Code,
            Kind::Note | Kind::Reply => ConfirmKind::Note,
            Kind::Task => ConfirmKind::Task,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConfirmPayload {
    pub kind: ConfirmKind,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub hex: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_bundle: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clears_in: Option<u32>,
}

/// Notch / pill position. All values are logical points.
/// window_* are screen coordinates (top-left origin); notch_* are relative to the window.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Geometry {
    pub has_notch: bool,
    pub screen_x: f64,
    pub screen_y: f64,
    pub screen_w: f64,
    pub screen_h: f64,
    pub notch_x: f64,
    pub notch_w: f64,
    pub notch_h: f64,
    pub window_x: f64,
    pub window_y: f64,
    pub window_w: f64,
    pub window_h: f64,
    pub scale: f64,
}

pub const WINDOW_W: f64 = 640.0;
pub const WINDOW_H: f64 = 320.0;
pub const PILL_W: f64 = 180.0;
pub const SHELF_W: f64 = 600.0;
pub const SHELF_H: f64 = 280.0;
pub const CONFIRM_W: f64 = 360.0;
pub const CONFIRM_ROW_H: f64 = 36.0;
pub const REMINDER_W: f64 = 400.0;
pub const REMINDER_H: f64 = 78.0;

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

impl Rect {
    pub fn contains(&self, px: f64, py: f64) -> bool {
        px >= self.x && px <= self.x + self.w && py >= self.y && py <= self.y + self.h
    }
}

impl Geometry {
    /// Build the geometry for one screen.
    /// `screen_*` in top-left logical coordinates, `notch_left` = width of the menu bar area left of the notch.
    /// Area that opens the shelf on hover (screen coordinates): the notch, or a thin strip for the pill.
    pub fn hover_zone(&self) -> Rect {
        let x = self.window_x + self.notch_x;
        let h = if self.has_notch { self.notch_h + 6.0 } else { 6.0 };
        Rect { x: x - 6.0, y: self.screen_y, w: self.notch_w + 12.0, h }
    }

    /// Area of the confirmation pill (screen coordinates).
    pub fn confirm_rect(&self) -> Rect {
        let w = CONFIRM_W.max(self.notch_w + 40.0);
        let cx = self.window_x + self.notch_x + self.notch_w / 2.0;
        Rect { x: cx - w / 2.0, y: self.screen_y, w, h: self.notch_h + CONFIRM_ROW_H }
    }

    /// Dragging something into this area opens the shelf (screen coordinates).
    pub fn drop_zone(&self) -> Rect {
        let x = self.window_x + self.notch_x;
        Rect { x: x - 70.0, y: self.screen_y, w: self.notch_w + 140.0, h: self.notch_h + 40.0 }
    }

    /// Area of a reminder (screen coordinates).
    pub fn reminder_rect(&self) -> Rect {
        let cx = self.window_x + self.notch_x + self.notch_w / 2.0;
        Rect { x: cx - REMINDER_W / 2.0, y: self.screen_y, w: REMINDER_W, h: self.notch_h + REMINDER_H }
    }

    /// Area of the open shelf (screen coordinates).
    pub fn shelf_rect(&self) -> Rect {
        let cx = self.window_x + self.notch_x + self.notch_w / 2.0;
        Rect { x: cx - SHELF_W / 2.0, y: self.screen_y, w: SHELF_W, h: self.notch_h + SHELF_H }
    }

    pub fn for_screen(
        screen_x: f64,
        screen_y: f64,
        screen_w: f64,
        screen_h: f64,
        notch: Option<(f64, f64, f64)>, // (left_area_width, notch_width, notch_height)
        scale: f64,
    ) -> Self {
        let (has_notch, notch_left, notch_w, notch_h) = match notch {
            Some((left, w, h)) if w > 0.0 && h > 0.0 => (true, left, w, h),
            _ => (false, (screen_w - PILL_W) / 2.0, PILL_W, 0.0),
        };
        let centre = screen_x + notch_left + notch_w / 2.0;
        let window_x = (centre - WINDOW_W / 2.0).round();
        Geometry {
            has_notch,
            screen_x,
            screen_y,
            screen_w,
            screen_h,
            notch_x: screen_x + notch_left - window_x,
            notch_w,
            notch_h,
            window_x,
            window_y: screen_y,
            window_w: WINDOW_W,
            window_h: WINDOW_H,
            scale,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn notch_is_centred_in_window() {
        let g = Geometry::for_screen(0.0, 0.0, 1512.0, 982.0, Some((656.0, 200.0, 38.0)), 2.0);
        assert!(g.has_notch);
        assert_eq!(g.window_x, 436.0);
        assert_eq!(g.notch_x, 220.0);
        assert_eq!(g.notch_x + g.notch_w / 2.0, WINDOW_W / 2.0);
    }

    #[test]
    fn zones() {
        let g = Geometry::for_screen(0.0, 0.0, 1512.0, 982.0, Some((656.0, 200.0, 38.0)), 2.0);
        assert!(g.hover_zone().contains(756.0, 10.0));
        assert!(!g.hover_zone().contains(756.0, 60.0));
        assert!(g.shelf_rect().contains(756.0, 300.0));
        assert!(!g.shelf_rect().contains(100.0, 10.0));
        assert!(g.confirm_rect().contains(600.0, 60.0));
        assert!(g.drop_zone().contains(600.0, 70.0) && !g.drop_zone().contains(500.0, 10.0));
        assert!(g.reminder_rect().contains(600.0, 110.0) && !g.reminder_rect().contains(600.0, 130.0));
        let p = Geometry::for_screen(0.0, 0.0, 1920.0, 1080.0, None, 1.0);
        assert!(p.hover_zone().contains(960.0, 2.0));
        assert!(!p.hover_zone().contains(960.0, 20.0));
    }

    #[test]
    fn no_notch_gives_pill() {
        let g = Geometry::for_screen(1512.0, 0.0, 1920.0, 1080.0, None, 1.0);
        assert!(!g.has_notch);
        assert_eq!(g.notch_w, PILL_W);
        assert_eq!(g.notch_h, 0.0);
        assert_eq!(g.window_x, 1512.0 + 960.0 - 320.0);
    }
}
