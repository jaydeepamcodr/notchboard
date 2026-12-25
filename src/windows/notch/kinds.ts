import type { Kind } from "../../lib/types";
import { Code, Drop, FileIcon, Globe, Note, Picture, TaskCheck, TextLines } from "../../components/icons";

export const KINDS: Record<Kind, { label: string; color: string; icon: typeof Globe }> = {
  text: { label: "Text", color: "var(--kind-text)", icon: TextLines },
  link: { label: "Link", color: "var(--kind-link)", icon: Globe },
  image: { label: "Image", color: "var(--kind-image)", icon: Picture },
  file: { label: "File", color: "var(--kind-file)", icon: FileIcon },
  color: { label: "Color", color: "var(--kind-color)", icon: Drop },
  code: { label: "Code", color: "var(--kind-code)", icon: Code },
  note: { label: "Note", color: "var(--kind-note)", icon: Note },
  task: { label: "Task", color: "var(--kind-task)", icon: TaskCheck },
};
