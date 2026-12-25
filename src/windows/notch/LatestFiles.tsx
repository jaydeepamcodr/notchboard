import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { ago } from "../../lib/format";
import type { LatestFile, LatestFiles as Files } from "../../lib/types";
import { FileLine } from "../../components/icons";

export default function LatestFiles({ onUse }: { onUse: (path: string, paste: boolean) => void }) {
  const [files, setFiles] = useState<Files | null>(null);

  useEffect(() => {
    api.latestFiles().then(setFiles, () => setFiles({ screenshot: null, download: null, blocked: false }));
  }, []);

  const row = (title: string, file: LatestFile | null) => (
    <div className="flex h-12 items-center gap-2.5 px-1.5">
      <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-ink/10">
        {file?.thumb ? <img src={file.thumb} alt="" className="size-full object-cover" draggable={false} /> : <FileLine className="size-4 opacity-50" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[12px] leading-4 font-semibold">
          {title}
          {file && <span className="ml-1.5 font-normal text-ink/60">{ago(file.at)}</span>}
        </span>
        <span className="block truncate text-[11px] leading-4 text-ink/70" title={file?.name}>
          {file?.name ?? (files ? "Nothing found" : "Looking…")}
        </span>
      </span>
      {file && (
        <>
          <button className="btn btn-sm" title="Add it as a card, ready to drag" onClick={() => onUse(file.path, false)}>
            Keep
          </button>
          <button className="btn btn-sm btn-primary" title="Paste into the app you were using" onClick={() => onUse(file.path, true)}>
            Paste
          </button>
        </>
      )}
    </div>
  );

  return (
    <div role="dialog" aria-label="Last screenshot and download" className="absolute top-full right-0 z-40 mt-1 w-[320px] rounded-lg border border-ink/10 bg-(--popover) p-1.5 text-ink shadow-2xl">
      {row("Screenshot", files?.screenshot ?? null)}
      {row("Download", files?.download ?? null)}
      {files?.blocked && (
        <button className="btn btn-sm btn-tint mt-1 w-full" onClick={() => void api.openSystemSettings("files")}>
          Allow Notchboard to look in these folders
        </button>
      )}
    </div>
  );
}
