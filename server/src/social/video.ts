import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { config } from "../config.js";
import { putObject } from "../storage.js";
import type { CaptionCopy } from "./copy.js";

export interface AssembleVideoInput {
  sourceImage: string; // URL or data URL of 2D floor plan
  renderedImage: string; // URL or data URL of 3D render
  copy: Pick<CaptionCopy, "captions" | "hook">;
  durationSec?: number;
  keyPrefix: string;
}

function run(binary: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stderr = "";
    child.stderr.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${binary} exited with ${code}: ${stderr.slice(-600)}`));
    });
  });
}

async function loadImage(url: string, dest: string): Promise<void> {
  if (url.startsWith("data:")) {
    const match = /^data:([^;,]+)?;base64,(.*)$/s.exec(url);
    if (!match) throw new Error("Invalid data URL for video input");
    await writeFile(dest, Buffer.from(match[2] ?? "", "base64"));
    return;
  }
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Unable to fetch image (${response.status})`);
  await writeFile(dest, Buffer.from(await response.arrayBuffer()));
}

/** Escapes text for ffmpeg's drawtext filter (single-quoted form). */
function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/:/g, "\\:")
    .replace(/%/g, "\\%")
    .replace(/\n/g, " ");
}

/**
 * Builds a 9:16 MP4 from the 2D floor plan + 3D render:
 *  - 0–1s: 2D blueprint with a "BEFORE" label and hook
 *  - 1s–3.5s: animated wipe/zoom reveal from 2D into the 3D render
 *  - remaining: 3D render with burned-in dynamic captions
 *  - optional ambient audio track muxed under the video
 */
export async function assembleBeforeAfterVideo(input: AssembleVideoInput): Promise<Buffer> {
  const durationSec = input.durationSec ?? 15;
  const dir = await mkdtemp(join(tmpdir(), "panda-draft-video-"));
  try {
    const sourcePath = join(dir, "source.img");
    const renderPath = join(dir, "render.img");
    await Promise.all([loadImage(input.sourceImage, sourcePath), loadImage(input.renderedImage, renderPath)]);

    const revealStart = 1;
    const revealDuration = 2.5;
    const captions = input.copy.captions ?? [];

    const drawtexts = captions.map((caption) => {
      const text = escapeDrawtext(caption.text);
      return (
        `drawtext=text='${text}':fontcolor=white:fontsize=46:borderw=3:bordercolor=black@0.8:` +
        `x=(w-text_w)/2:y=h-260:enable='between(t,${caption.startMs / 1000},${caption.endMs / 1000})'`
      );
    });
    const hookText = escapeDrawtext(input.copy.hook);
    const hook =
      `drawtext=text='${hookText}':fontcolor=white:fontsize=40:borderw=3:bordercolor=black@0.8:` +
      `x=(w-text_w)/2:y=140:enable='lt(t,${revealStart + revealDuration})'`;

    const renderSegSec = durationSec - revealStart;
    const captionFilters = [hook, ...drawtexts].join(",");

    // Segment A: original 2D floor plan, 0–revealStart seconds.
    // Segment B: 3D render with slow zoom, revealStart–duration seconds.
    // Joined by a horizontal wipe transition (xfade), then the hook + captions
    // are burned onto the joined stream.
    const finalFilter = [
      `[0:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p,` +
        `drawtext=text='2D FLOOR PLAN':fontcolor=white:fontsize=54:borderw=4:bordercolor=black@0.85:x=(w-text_w)/2:y=90,` +
        `trim=duration=${revealStart},setpts=PTS-STARTPTS[a]`,
      `[1:v]scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p,` +
        `zoompan=z='min(zoom+0.0009,1.12)':d=${Math.max(1, Math.round(renderSegSec * 30))}:s=1080x1920:fps=30,` +
        `drawtext=text='3D RENDER':fontcolor=white:fontsize=54:borderw=4:bordercolor=black@0.85:x=(w-text_w)/2:y=90,` +
        `trim=duration=${renderSegSec},setpts=PTS-STARTPTS[b0]`,
      `[a][b0]xfade=transition=wipeleft:duration=${revealDuration}:offset=${revealStart}[x]`,
      `[x]${captionFilters}[v]`,
    ];

    const args = [
      "-y",
      "-loop", "1", "-t", String(durationSec), "-i", sourcePath,
      "-loop", "1", "-t", String(durationSec), "-i", renderPath,
    ];
    let audioInput: string | null = null;
    if (config.video.ambientAudioUrl) {
      audioInput = join(dir, "ambient.audio");
      await loadImage(config.video.ambientAudioUrl, audioInput).catch(() => {
        audioInput = null;
      });
    }
    const hasAudio = Boolean(audioInput);
    if (audioInput) args.push("-stream_loop", "-1", "-t", String(durationSec), "-i", audioInput);

    args.push("-filter_complex", finalFilter.join(";"), "-map", "[v]");
    if (hasAudio) args.push("-map", "2:a", "-c:a", "aac", "-b:a", "128k", "-shortest");
    args.push(
      "-c:v", "libx264",
      "-preset", "veryfast",
      "-crf", "22",
      "-pix_fmt", "yuv420p",
      "-r", "30",
      "-t", String(durationSec),
      "-movflags", "+faststart",
      join(dir, "out.mp4"),
    );

    await run(config.video.ffmpegPath, args);
    return await readFile(join(dir, "out.mp4"));
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function storeVideo(key: string, buffer: Buffer): Promise<{ key: string; url: string }> {
  return putObject(key, buffer, "video/mp4");
}
