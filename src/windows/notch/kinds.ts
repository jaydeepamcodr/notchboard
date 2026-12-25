import type { Kind } from "../../lib/types";
import { Code, Drop, FileIcon, Globe, Note, Picture, TaskCheck, TextLines } from "../../components/icons";

export const KINDS: Record<Kind, { label: string; color: string; icon: typeof Globe }> = {
  text: { label: "Text", color: "#C7C7CC", icon: TextLines },
  link: { label: "Link", color: "#64D2FF", icon: Globe },
  image: { label: "Image", color: "#FF8FB1", icon: Picture },
  file: { label: "File", color: "#7DB2FF", icon: FileIcon },
  color: { label: "Color", color: "#FF9F5A", icon: Drop },
  code: { label: "Code", color: "#7EE2B8", icon: Code },
  note: { label: "Note", color: "#FFD60A", icon: Note },
  task: { label: "Task", color: "#5BE07D", icon: TaskCheck },
};
