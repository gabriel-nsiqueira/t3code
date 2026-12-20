import { it } from "@effect/vitest";
import {
  EMPTY_SPEECH_SYNTHESIS_CATALOG,
  type SpeechSynthesisCatalog,
  type SpeechSynthesisError,
  type SpeechSynthesisRequest,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Stream from "effect/Stream";
import * as FetchHttpClient from "effect/http/FetchHttpClient";
import { expect, vi } from "vite-plus/test";
import type { SpeechSynthesisPart } from "./CloudSpeech.ts";
import * as LocalSpeechSynthesis from "./LocalSpeechSynthesis.ts";
import * as VoiceServerSynthesis from "./VoiceServerSynthesis.ts";

const LOCAL_CATALOG: SpeechSynthesisCatalog = {
  ...EMPTY_SPEECH_SYNTHESIS_CATALOG,
  defaultModel: "kokoro-82m",
  supportsModelSelection: false,
  models: [{ id: "kokoro-82m", name: "Kokoro", voices: ["af_heart"] }],
};

const localStream = vi.fn(
  (_request: SpeechSynthesisRequest): Stream.Stream<SpeechSynthesisPart, SpeechSynthesisError> =>
    Stream.make(Uint8Array.of(1, 2, 3)),
);

const service = LocalSpeechSynthesis.LocalSpeechSynthesis.pipe(
  Effect.provide(
    VoiceServerSynthesis.layer.pipe(
      Layer.provide(FetchHttpClient.layer),
      Layer.provide(
        Layer.succeed(
          LocalSpeechSynthesis.LocalSpeechSynthesis,
          LocalSpeechSynthesis.LocalSpeechSynthesis.of({
            catalog: Effect.succeed(LOCAL_CATALOG),
            download: () => Effect.succeed(LOCAL_CATALOG),
            cancel: () => Effect.succeed(LOCAL_CATALOG),
            prepare: () => Effect.void,
            link: () => Effect.succeed(LOCAL_CATALOG),
            remove: () => Effect.succeed(LOCAL_CATALOG),
            stream: localStream,
            wordTiming: Effect.undefined,
            align: () => Effect.succeed([]),
          }),
        ),
      ),
    ),
  ),
);

// A mono 16 bit WAV of `samples` samples, each holding its own index so the PCM can be traced.
function wav(samples: number, rate = 24_000) {
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, value: string) =>
    [...value].forEach((char, index) => view.setUint8(at + index, char.charCodeAt(0)));
  text(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let index = 0; index < samples; index++) view.setInt16(44 + index * 2, index % 1000, true);
  return bytes;
}

const request: SpeechSynthesisRequest = {
  text: "Привет! Как дела? Это Глаша.",
  model: VoiceServerSynthesis.VOICE_SERVER_MODEL_ID,
  voice: "glasha",
  speed: 1,
  language: "auto",
};

it("joins sentences into pieces that point back into the text", () => {
  const text =
    "One short line. Another short line.\nA third line that is a bit longer than the rest.";
  const pieces = VoiceServerSynthesis.voiceServerPieces(text, 50);
  expect(pieces.map((piece) => piece.text)).toEqual([
    "One short line. Another short line.",
    "A third line that is a bit longer than the rest.",
  ]);
  for (const piece of pieces) expect(text.slice(piece.start, piece.end)).toBe(piece.text);
});

it("splits a sentence longer than the limit", () => {
  const text = `${"word ".repeat(200).trim()}.`;
  const pieces = VoiceServerSynthesis.voiceServerPieces(text, 300);
  expect(pieces.length).toBeGreaterThan(1);
  for (const piece of pieces) {
    expect(piece.text.length).toBeLessThanOrEqual(300);
    expect(text.slice(piece.start, piece.end)).toBe(piece.text);
  }
  expect(pieces.map((piece) => piece.text).join(" ")).toBe(text);
});

it("reads the samples of a WAV file", () => {
  const audio = VoiceServerSynthesis.wavPcm(wav(10, 22_050));
  expect(audio?.rate).toBe(22_050);
  expect(audio?.channels).toBe(1);
  expect(audio?.pcm.length).toBe(20);
  expect(VoiceServerSynthesis.wavPcm(Uint8Array.of(1, 2, 3))).toBeUndefined();
});

it.effect("adds the voice server's voices to the local catalog", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>(async () =>
      Response.json({
        voices: [
          { name: "dasha", language: "russian" },
          { name: "glasha", language: "russian" },
        ],
      }),
    );
    const catalog = yield* (yield* service).catalog.pipe(
      Effect.provideService(FetchHttpClient.Fetch, upstream),
    );
    expect(String(upstream.mock.calls[0]?.[0])).toBe("http://127.0.0.1:8765/voices");
    expect(catalog.defaultModel).toBe("kokoro-82m");
    expect(catalog.supportsModelSelection).toBe(true);
    expect(catalog.models.at(-1)).toMatchObject({
      id: VoiceServerSynthesis.VOICE_SERVER_MODEL_ID,
      voices: ["dasha", "glasha"],
      voiceNames: { dasha: "Dasha", glasha: "Glasha" },
      languages: ["ru"],
      install: { state: "installed", size: 0 },
      speedAppliedByProvider: false,
    });
  }),
);

it.effect("leaves the local catalog alone while the voice server is down", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>(async () => {
      throw new TypeError("fetch failed");
    });
    const catalog = yield* (yield* service).catalog.pipe(
      Effect.provideService(FetchHttpClient.Fetch, upstream),
    );
    expect(catalog).toEqual(LOCAL_CATALOG);
  }),
);

it.effect("speaks the voice server model through the server as MP3 with timed PCM", () =>
  Effect.gen(function* () {
    const bodies: Array<Record<string, unknown>> = [];
    const upstream = vi.fn<typeof fetch>(async (_url, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      return new Response(wav(2400), { headers: { "content-type": "audio/wav" } });
    });
    const long: SpeechSynthesisRequest = {
      ...request,
      text: `${"Первое предложение здесь. ".repeat(20)}${"Второе предложение там. ".repeat(20)}`.trim(),
    };
    const parts = yield* (yield* service)
      .stream(long)
      .pipe(Stream.runCollect, Effect.provideService(FetchHttpClient.Fetch, upstream));
    const pcm = parts.filter((part) => !(part instanceof Uint8Array) && "pcm" in part) as Array<{
      pcm: Int16Array;
      rate: number;
      startSeconds: number;
      span: { start: number; end: number };
    }>;
    const mp3 = parts.filter((part) => part instanceof Uint8Array);
    const pieces = VoiceServerSynthesis.voiceServerPieces(long.text);
    expect(pieces.length).toBeGreaterThan(2);
    expect(bodies.length).toBe(pieces.length);
    expect(bodies[0]).toMatchObject({
      voice: "glasha",
      format: "wav",
      check: false,
      readable: true,
    });
    expect(pcm.map((part) => Math.round(part.startSeconds * 10) / 10)).toEqual(
      pieces.map((_, index) => index / 10),
    );
    expect(pcm.every((part) => part.rate === 24_000 && part.pcm.length === 2400)).toBe(true);
    expect(long.text.slice(pcm[0]!.span.start, pcm.at(-1)!.span.end)).toBe(long.text);
    expect(mp3.reduce((size, part) => size + part.byteLength, 0)).toBeGreaterThan(0);
    expect(localStream).not.toHaveBeenCalled();
  }),
);

it.effect("leaves other local models to the local provider", () =>
  Effect.gen(function* () {
    const parts = yield* (yield* service)
      .stream({ ...request, model: "kokoro-82m" })
      .pipe(Stream.runCollect);
    expect(parts).toEqual([Uint8Array.of(1, 2, 3)]);
  }),
);

it.effect("reports an unknown voice as an unavailable model", () =>
  Effect.gen(function* () {
    const upstream = vi.fn<typeof fetch>(async () => new Response("{}", { status: 404 }));
    const error = yield* (yield* service)
      .stream({ ...request, voice: "nobody" })
      .pipe(Stream.runDrain, Effect.flip, Effect.provideService(FetchHttpClient.Fetch, upstream));
    expect(error.reason).toBe("model-unavailable");
  }),
);
