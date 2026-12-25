import type { RefObject } from "react";
import { motion } from "motion/react";
import { Pencil, TaskCheck } from "../../components/icons";

interface Props {
  field: RefObject<HTMLTextAreaElement | null>;
  text: string;
  task: boolean;
  reminders: boolean;
  width: number;
  height: number;
  left: number;
  animated: boolean;
  onText: (t: string) => void;
  onTask: () => void;
  onFocus: (on: boolean) => void;
  onSave: () => void;
}

/** An empty note that is always the first card: write on it, and ↩ drops it into the Notes pocket. */
export default function BlankNote({ field, text, task, reminders, width, height, left, animated, onText, onTask, onFocus, onSave }: Props) {
  return (
    <motion.div
      className="paper absolute z-10 flex cursor-text flex-col overflow-hidden rounded-[10px] bg-[#ffc54d] shadow-[var(--card-shadow)] focus-within:shadow-[0_0_0_2px_#fff,0_3px_12px_rgba(0,0,0,0.3)]"
      style={{ width, height, left, top: left }}
      initial={animated ? { opacity: 0, y: -26, rotate: -2 } : false}
      animate={{ opacity: 1, y: 0, rotate: 0 }}
      transition={{ type: "spring", stiffness: 480, damping: 30 }}
      onClick={() => field.current?.focus()}
    >
      <textarea
        ref={field}
        value={text}
        aria-label={task ? "New task" : "New note"}
        placeholder={task ? (reminders ? "Add a task, like “call bank 5pm”" : "Add a task") : "Write a note"}
        className="notes-scroll min-h-0 w-full flex-1 resize-none bg-transparent px-2.5 pt-2.5 text-[13px] leading-[17px] font-medium outline-none placeholder:text-ink/65"
        onChange={(e) => onText(e.target.value)}
        onFocus={() => onFocus(true)}
        onBlur={() => onFocus(false)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            onSave();
          }
        }}
      />
      <div className="flex items-center justify-between p-1.5" onMouseDown={(e) => e.preventDefault()}>
        <button
          className="btn btn-sm"
          title={task ? "Saving as a task. Click for a note" : "Saving as a note. Click for a task"}
          onClick={(e) => {
            e.stopPropagation();
            onTask();
          }}
        >
          <motion.span key={task ? "task" : "note"} initial={{ scale: 0.4 }} animate={{ scale: 1 }}>
            {task ? <TaskCheck className="size-3.5" /> : <Pencil className="size-3.5" />}
          </motion.span>
          {task ? "Task" : "Note"}
        </button>
        {text.trim() && (
          <button
            className="btn btn-sm btn-primary"
            title="Save (⇧↩ for a new line)"
            onClick={(e) => {
              e.stopPropagation();
              onSave();
            }}
          >
            {"↩\u{FE0E}"}
          </button>
        )}
      </div>
    </motion.div>
  );
}
