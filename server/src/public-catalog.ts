/**
 * Static public catalog data: sample test videos and pre-loaded AI models.
 * Kept as plain data so the public endpoint works even when the DB/Redis is
 * unreachable (dev without Postgres) — and the bootstrap seed mirrors it.
 */

export interface SampleVideo {
  key: string;
  title: string;
  description: string;
  videoUrl: string;
  hashtags: string[];
  durationSec: number;
}

/**
 * 5 real, publicly hosted HTTPS MP4 streams used as playable test assets.
 * Labeled clearly as "Sample Test Video" — they are test fixtures only, not
 * user content.
 */
export const SAMPLE_VIDEOS: SampleVideo[] = [
  {
    key: "sample-1",
    title: "Sample Test Video #1",
    description: "Playable test clip for previewing, scheduling, and auto-commenting.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4",
    hashtags: ["#sample", "#pandadraft", "#testvideo", "#3drender"],
    durationSec: 15,
  },
  {
    key: "sample-2",
    title: "Sample Test Video #2",
    description: "Playable test clip for the content calendar and publishing queue.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4",
    hashtags: ["#sample", "#pandadraft", "#testvideo", "#architecture"],
    durationSec: 15,
  },
  {
    key: "sample-3",
    title: "Sample Test Video #3",
    description: "Playable test clip for validating custom social platform posting.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4",
    hashtags: ["#sample", "#pandadraft", "#testvideo", "#interiordesign"],
    durationSec: 15,
  },
  {
    key: "sample-4",
    title: "Sample Test Video #4",
    description: "Playable test clip for the approval-mode workflow and comments inbox.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4",
    hashtags: ["#sample", "#pandadraft", "#testvideo", "#floorplan"],
    durationSec: 15,
  },
  {
    key: "sample-5",
    title: "Sample Test Video #5",
    description: "Playable test clip for end-to-end scheduling and auto-reply testing.",
    videoUrl: "https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4",
    hashtags: ["#sample", "#pandadraft", "#testvideo", "#aidesign"],
    durationSec: 15,
  },
];

export interface BuiltInAiModel {
  name: string;
  provider: string;
  model: string;
  type: "RENDER" | "VIDEO";
  endpointUrl: string | null;
  prompt: string;
  style: string;
  isDefault: boolean;
  isBuiltIn: boolean;
}

export const BUILT_IN_AI_MODELS: BuiltInAiModel[] = [
  {
    name: "Gemini 2.5 Flash Image",
    provider: "gemini",
    model: "gemini-2.5-flash-image-preview",
    type: "RENDER",
    endpointUrl: null,
    prompt:
      "Convert the input 2D architectural floor plan into a photorealistic top-down 3D architectural render. Preserve exact geometry, remove all text and labels, add realistic furniture and studio lighting.",
    style: "*",
    isDefault: true,
    isBuiltIn: true,
  },
  {
    name: "Panda Draft 3D Architectural Engine",
    provider: "panda-draft",
    model: "panda-draft-3d-architectural-v2",
    type: "RENDER",
    endpointUrl: null,
    prompt:
      "Rebuild the 2D floor plan as a fully furnished top-down 3D architectural visualization, keeping walls, doors and windows in their exact positions with warm contemporary materials.",
    style: "*",
    isDefault: false,
    isBuiltIn: true,
  },
  {
    name: "Vertical 9:16 FFmpeg Reel Composer",
    provider: "ffmpeg",
    model: "ffmpeg-x264-wipe-v1",
    type: "VIDEO",
    endpointUrl: null,
    prompt:
      "Assemble the 2D floor plan and 3D render into a 1080x1920 MP4 with a wipe-left reveal, burned-in captions, and an ambient track.",
    style: "*",
    isDefault: true,
    isBuiltIn: true,
  },
  {
    name: "WAN / LTX Video Generator",
    provider: "custom",
    model: "wan2.1-ltx-9x16",
    type: "VIDEO",
    endpointUrl: null,
    prompt:
      "Generate a short 9:16 motion video from the 3D render with a smooth camera push-in and subtle lighting shimmer.",
    style: "*",
    isDefault: false,
    isBuiltIn: true,
  },
];
