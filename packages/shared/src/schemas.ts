import { z } from 'zod';

export const BOOK_FORMATS = [
  'pdf',
  'epub',
  'txt',
  'md',
  'html',
  'docx',
  'fb2',
  'cbz',
  'mobi',
  'azw3',
  'rtf',
  'odt',
] as const;

export type BookFormat = (typeof BOOK_FORMATS)[number];

export const BookFormatSchema = z.enum(BOOK_FORMATS);

export const LayoutTypeSchema = z.enum(['fixed', 'reflowable']);
export type LayoutType = z.infer<typeof LayoutTypeSchema>;

export const PAPER_COLOR_PRESETS = {
  ivory: { label: 'Ivory', hex: '#f6f1e3', inkHex: '#241e18' },
  cream: { label: 'Warm Cream', hex: '#efe5cc', inkHex: '#2a2117' },
  white: { label: 'Bright White', hex: '#fafaf7', inkHex: '#18181b' },
  parchment: { label: 'Parchment', hex: '#e4d5b7', inkHex: '#2f2214' },
  sepia: { label: 'Aged Sepia', hex: '#d8c39e', inkHex: '#2c1e10' },
  night: { label: 'Night Slate', hex: '#212227', inkHex: '#dedad0' },
} as const;

export type PaperColorPreset = keyof typeof PAPER_COLOR_PRESETS;
export const PaperColorPresetSchema = z.enum([
  'ivory',
  'cream',
  'white',
  'parchment',
  'sepia',
  'night',
  'custom',
]);

export const LIGHT_PRESETS = {
  daylight: {
    label: 'Daylight',
    ambientColor: '#eef3ff',
    ambientIntensity: 0.85,
    keyColor: '#fffdf7',
    keyIntensity: 1.25,
    warmth: 0.15,
    flicker: 0,
    bgColor: '#1b1d22',
  },
  lamp: {
    label: 'Warm Lamp',
    ambientColor: '#3a2d20',
    ambientIntensity: 0.6,
    keyColor: '#ffd9a8',
    keyIntensity: 1.45,
    warmth: 0.55,
    flicker: 0,
    bgColor: '#161310',
  },
  candlelight: {
    label: 'Candlelight',
    ambientColor: '#2d1a0e',
    ambientIntensity: 0.42,
    keyColor: '#ffb35c',
    keyIntensity: 1.55,
    warmth: 0.88,
    flicker: 0.14,
    bgColor: '#110b08',
  },
  fireplace: {
    label: 'Fireplace',
    ambientColor: '#33170d',
    ambientIntensity: 0.48,
    keyColor: '#ff8a47',
    keyIntensity: 1.65,
    warmth: 0.95,
    flicker: 0.2,
    bgColor: '#120907',
  },
  moonlight: {
    label: 'Moonlight',
    ambientColor: '#172236',
    ambientIntensity: 0.55,
    keyColor: '#b7d4ff',
    keyIntensity: 1.15,
    warmth: 0.05,
    flicker: 0,
    bgColor: '#0a0f18',
  },
} as const;

export type LightPreset = keyof typeof LIGHT_PRESETS;
export const LightPresetSchema = z.enum([
  'daylight',
  'lamp',
  'candlelight',
  'fireplace',
  'moonlight',
]);

export const FontFamilySchema = z.enum(['serif', 'garamond', 'sans', 'mono']);
export type FontFamily = z.infer<typeof FontFamilySchema>;

export const ReaderSettingsSchema = z.object({
  paperColor: PaperColorPresetSchema,
  customPaperHex: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  lightPreset: LightPresetSchema,
  lightIntensity: z.number().min(0.2).max(2.0),
  lightWarmth: z.number().min(0).max(1),
  lightAngle: z.number().min(-1).max(1),
  paperAge: z.number().min(0).max(100),
  paperWear: z.number().min(0).max(100),
  paperWeight: z.number().min(50).max(200),
  fontSize: z.number().min(12).max(28),
  fontFamily: FontFamilySchema,
  pdfScale: z.number().min(0.85).max(1.6).default(1.0),
});

export type ReaderSettings = z.infer<typeof ReaderSettingsSchema>;

export const DEFAULT_READER_SETTINGS: ReaderSettings = {
  paperColor: 'ivory',
  customPaperHex: '#f6f1e3',
  lightPreset: 'lamp',
  lightIntensity: 1.1,
  lightWarmth: 0.5,
  lightAngle: 0.25,
  paperAge: 18,
  paperWear: 22,
  paperWeight: 90,
  fontSize: 17,
  fontFamily: 'serif',
  pdfScale: 1.0,
};

export const AnnotationToolSchema = z.enum(['pencil', 'marker', 'pen']);
export type AnnotationTool = z.infer<typeof AnnotationToolSchema>;

export const StrokePointSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  p: z.number().min(0).max(1).optional(),
});
export type StrokePoint = z.infer<typeof StrokePointSchema>;

export const AnnotationStrokeSchema = z.object({
  id: z.string().min(1),
  tool: AnnotationToolSchema,
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  width: z.number().min(0.5).max(80),
  opacity: z.number().min(0.05).max(1),
  points: z.array(StrokePointSchema).min(1),
});
export type AnnotationStroke = z.infer<typeof AnnotationStrokeSchema>;

export const PageAnnotationsPayloadSchema = z.object({
  strokes: z.array(AnnotationStrokeSchema),
});
export type PageAnnotationsPayload = z.infer<typeof PageAnnotationsPayloadSchema>;

export const BookMetadataSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  author: z.string(),
  format: BookFormatSchema,
  layoutType: LayoutTypeSchema,
  pageCount: z.number().int().min(1),
  coverColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  hasCoverImage: z.boolean(),
  currentPage: z.number().int().min(1),
  fileSize: z.number().int().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BookMetadata = z.infer<typeof BookMetadataSchema>;

export const ContentBlockSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('heading'),
    level: z.number().int().min(1).max(6),
    text: z.string(),
  }),
  z.object({
    type: z.literal('paragraph'),
    text: z.string(),
  }),
  z.object({
    type: z.literal('blockquote'),
    text: z.string(),
  }),
  z.object({
    type: z.literal('code'),
    text: z.string(),
  }),
  z.object({
    type: z.literal('divider'),
  }),
]);
export type ContentBlock = z.infer<typeof ContentBlockSchema>;

export const ChapterSchema = z.object({
  id: z.string(),
  title: z.string(),
  tocLevel: z.number().int().min(0).max(6).optional(),
  blocks: z.array(ContentBlockSchema),
});
export type Chapter = z.infer<typeof ChapterSchema>;

export const ReflowableBookContentSchema = z.object({
  bookId: z.string(),
  chapters: z.array(ChapterSchema),
});
export type ReflowableBookContent = z.infer<typeof ReflowableBookContentSchema>;

const EXT_TO_FORMAT: Record<string, BookFormat> = {
  pdf: 'pdf',
  epub: 'epub',
  txt: 'txt',
  text: 'txt',
  md: 'md',
  markdown: 'md',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  docx: 'docx',
  fb2: 'fb2',
  cbz: 'cbz',
  mobi: 'mobi',
  prc: 'mobi',
  azw3: 'azw3',
  azw: 'azw3',
  rtf: 'rtf',
  odt: 'odt',
};

export function detectFormatFromFilename(filename: string): BookFormat | null {
  const match = /\.([a-z0-9]+)$/i.exec(filename.trim());
  if (!match) return null;
  const ext = match[1].toLowerCase();
  return EXT_TO_FORMAT[ext] ?? null;
}
