import { z } from "zod";

export const MAX_TURNS = 20;
export const MAX_MESSAGE_CHARS = 2_000;
export const MAX_TOTAL_BYTES = 16_000;
export const MAX_BODY_BYTES = 48_000;

const message = z.object({
  role: z.enum(["user", "assistant"]),
  content: z.string().trim().min(1).max(MAX_MESSAGE_CHARS),
});

export const chatRequestSchema = z
  .object({
    messages: z.array(message).min(1).max(MAX_TURNS),
    locale: z.enum(["es", "en"]).default("es"),
  })
  .strict()
  .refine((v) => v.messages.at(-1)?.role === "user", {
    message: "last message must be from user",
  })
  .refine(
    (v) =>
      v.messages.reduce(
        (n, m) => n + new TextEncoder().encode(m.content).length,
        0,
      ) <= MAX_TOTAL_BYTES,
    { message: "history too large" },
  );

export type ChatRequest = z.infer<typeof chatRequestSchema>;
