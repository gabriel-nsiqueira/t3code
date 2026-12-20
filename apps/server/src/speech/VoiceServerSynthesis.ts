// Fork addition: Gabriel's local Qwen3-TTS voice server (~/dev/tools/voice-server) as a model of the local provider.
import {
  SpeechSynthesisError,
  type SpeechSynthesisCatalog,
  type SpeechSynthesisRequest,
} from "@t3tools/contracts";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { FetchHttpClient, HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import type { SpeechSynthesisPart } from "./CloudSpeech.ts";
import { LocalSpeechSynthesis } from "./LocalSpeechSynthesis.ts";
import {
  isEncodableFormat,
  speechSentenceSpans,
  splitAtPunctuation,
  streamingMp3Encoder,
} from "./synthesisAudio.ts";

export const VOICE_SERVER_MODEL_ID = "voice-server";
const VOICE_SERVER_URL_ENV = "T3CODE_VOICE_SERVER_URL";
const DEFAULT_VOICE_SERVER_URL = "http://127.0.0.1:8765";
// The server takes 2,000 characters after its readable rewrite lengthens code names; short pieces start sooner.
const PIECE_LIMIT = 300;
// Silence the server appends to each piece, a short pause between pieces of one reply.
const PIECE_PAUSE_SECONDS = 0.25;
// Qwen3-TTS language names as the language codes local models declare.
const LANGUAGE_CODES: Record<string, string> = {
  russian: "ru",
  english: "en",
  portuguese: "pt",
  spanish: "es",
  french: "fr",
  german: "de",
  italian: "it",
  japanese: "ja",
  korean: "ko",
  chinese: "zh",
};

const VoiceList = Schema.Struct({
  voices: Schema.Array(Schema.Struct({ name: Schema.String, language: Schema.String })),
});

export interface Piece {
  readonly text: string;
  readonly start: number;
  readonly end: number;
}

/** Halves a sentence longer than `limit` at punctuation until every part fits, keeping each part's place. */
function splitSentence(span: Piece, limit: number): Piece[] {
  const halves = span.text.length > limit ? splitAtPunctuation(span.text) : undefined;
  const head = halves?.[0];
  const tail = halves?.[1];
  if (head === undefined || tail === undefined) return [span];
  const cut = span.start + head.length;
  return [
    ...splitSentence(
      { text: head.trim(), start: span.start, end: span.start + head.trimEnd().length },
      limit,
    ),
    ...splitSentence(
      { text: tail.trim(), start: cut + tail.length - tail.trimStart().length, end: span.end },
      limit,
    ),
  ].filter((piece) => piece.text);
}

/** Sentences of `text` joined into pieces of at most `limit` characters, each with its place in `text`. */
export function voiceServerPieces(text: string, limit = PIECE_LIMIT): Piece[] {
  const sentences = speechSentenceSpans(text).flatMap((span) => splitSentence(span, limit));
  const pieces: Piece[] = [];
  for (const sentence of sentences) {
    const last = pieces.at(-1);
    if (last && sentence.end - last.start <= limit) {
      pieces[pieces.length - 1] = {
        text: text.slice(last.start, sentence.end),
        start: last.start,
        end: sentence.end,
      };
    } else {
      pieces.push(sentence);
    }
  }
  return pieces;
}

/** The 16 bit samples of a WAV file as little endian bytes, with its rate and channel count. */
export function wavPcm(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let channels = 0;
  let rate = 0;
  let bits = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    const id = String.fromCharCode(...bytes.subarray(at, at + 4));
    const size = view.getUint32(at + 4, true);
    if (id === "fmt ") {
      channels = view.getUint16(at + 10, true);
      rate = view.getUint32(at + 12, true);
      bits = view.getUint16(at + 22, true);
    } else if (id === "data") {
      if (bits !== 16 || !channels) return undefined;
      const length = Math.min(size, bytes.length - at - 8);
      return { pcm: bytes.subarray(at + 8, at + 8 + length - (length % 2)), rate, channels };
    }
    at += 8 + size + (size & 1);
  }
  return undefined;
}

const unavailable = (cause?: unknown) =>
  new SpeechSynthesisError({ provider: "local", reason: "unavailable", cause });

/** Wraps the local provider: the voice server's voices join its catalog, and its model is spoken by the server. */
export const layer = Layer.effect(
  LocalSpeechSynthesis,
  Effect.gen(function* () {
    const local = yield* LocalSpeechSynthesis;
    const http = yield* HttpClient.HttpClient;
    const baseUrl = (yield* Config.String(VOICE_SERVER_URL_ENV).pipe(
      Config.withDefault(DEFAULT_VOICE_SERVER_URL),
    )).replace(/\/+$/, "");
    const execute = (request: HttpClientRequest.HttpClientRequest) =>
      http
        .execute(request)
        .pipe(
          Effect.provideService(FetchHttpClient.RequestInit, { redirect: "error" }),
          Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        );

    // Left out of the catalog while the server is down, so the other local models still list.
    const voiceServerModel = execute(HttpClientRequest.get(`${baseUrl}/voices`)).pipe(
      Effect.flatMap(HttpClientResponse.schemaBodyJson(VoiceList)),
      Effect.timeout("3 seconds"),
      Effect.map(({ voices }) =>
        voices.length === 0
          ? []
          : [
              {
                id: VOICE_SERVER_MODEL_ID,
                name: "Voice server",
                description: `Qwen3-TTS voices cloned by the voice server at ${baseUrl}.`,
                voices: voices.map((voice) => voice.name),
                voiceNames: Object.fromEntries(
                  voices.map((voice) => [
                    voice.name,
                    voice.name.charAt(0).toUpperCase() + voice.name.slice(1),
                  ]),
                ),
                languages: [
                  ...new Set(
                    voices.map((voice) => LANGUAGE_CODES[voice.language] ?? voice.language),
                  ),
                ],
                install: { state: "installed" as const, size: 0 },
                speedAppliedByProvider: false,
              },
            ],
      ),
      Effect.orElseSucceed(() => []),
    );

    const catalog = Effect.gen(function* () {
      const base = yield* local.catalog;
      const extra = yield* voiceServerModel;
      if (extra.length === 0) return base;
      return {
        ...base,
        supportsModelSelection: true,
        models: [...base.models, ...extra],
      } satisfies SpeechSynthesisCatalog;
    });

    const speakPiece = Effect.fn("VoiceServerSynthesis.speakPiece")(
      function* (voice: string, piece: Piece) {
        const response = yield* execute(
          HttpClientRequest.post(`${baseUrl}/speak`).pipe(
            HttpClientRequest.bodyJsonUnsafe({
              voice,
              text: piece.text,
              format: "wav",
              check: false,
              // Code names, versions and numbers come out as words, for English voices.
              readable: true,
              pad_end: PIECE_PAUSE_SECONDS,
            }),
          ),
        ).pipe(Effect.mapError(unavailable));
        if (response.status === 404)
          return yield* new SpeechSynthesisError({
            provider: "local",
            reason: "model-unavailable",
          });
        if (response.status === 429)
          return yield* new SpeechSynthesisError({ provider: "local", reason: "rate-limit" });
        if (response.status < 200 || response.status >= 300) return yield* unavailable();
        const audio = wavPcm(
          new Uint8Array(yield* response.arrayBuffer.pipe(Effect.mapError(unavailable))),
        );
        if (!audio || !isEncodableFormat(audio.rate, audio.channels)) return yield* unavailable();
        return { piece, ...audio };
      },
      // The server runs one generation at a time, so a piece may wait behind other apps' lines.
      Effect.timeoutOrElse({ duration: "2 minutes", orElse: () => Effect.fail(unavailable()) }),
    );

    const voiceServerStream = (request: SpeechSynthesisRequest) =>
      Stream.suspend(() => {
        let encoder: Awaited<ReturnType<typeof streamingMp3Encoder>> | undefined;
        let rate = 0;
        let seconds = 0;
        return Stream.fromIterable(voiceServerPieces(request.text)).pipe(
          Stream.mapEffect((piece) => speakPiece(request.voice, piece), { concurrency: 2 }),
          Stream.mapEffect(({ piece, pcm: bytes, rate: pieceRate, channels }) =>
            Effect.gen(function* () {
              // One encoder spans the whole reply, so PCM time is MP3 time.
              if (!encoder) {
                rate = pieceRate;
                encoder = yield* Effect.promise(() => streamingMp3Encoder(rate, channels));
              }
              if (pieceRate !== rate) return yield* unavailable();
              const { pcm, mp3 } = encoder.push(bytes);
              const parts: SpeechSynthesisPart[] = [
                { pcm, rate, startSeconds: seconds, span: { start: piece.start, end: piece.end } },
              ];
              if (mp3.length) parts.push(mp3);
              seconds += pcm.length / rate;
              return parts;
            }),
          ),
          Stream.flatMap((parts) => Stream.fromIterable(parts)),
          Stream.concat(
            Stream.suspend(() => {
              const tail = encoder?.flush();
              return Stream.fromIterable<SpeechSynthesisPart>(tail?.length ? [tail] : []);
            }),
          ),
          Stream.withSpan("VoiceServerSynthesis.stream"),
        );
      });

    // The local methods answer with their own catalog, so each answer is replaced by the one with the voice server.
    return LocalSpeechSynthesis.of({
      ...local,
      catalog,
      download: Effect.fn("VoiceServerSynthesis.download")(function* (modelId: string) {
        if (modelId !== VOICE_SERVER_MODEL_ID) yield* local.download(modelId);
        return yield* catalog;
      }),
      cancel: Effect.fn("VoiceServerSynthesis.cancel")(function* (modelId: string) {
        yield* local.cancel(modelId);
        return yield* catalog;
      }),
      link: Effect.fn("VoiceServerSynthesis.link")(function* (source: string) {
        yield* local.link(source);
        return yield* catalog;
      }),
      remove: Effect.fn("VoiceServerSynthesis.remove")(function* (modelId: string) {
        yield* local.remove(modelId);
        return yield* catalog;
      }),
      prepare: Effect.fn("VoiceServerSynthesis.prepare")(function* (modelId: string) {
        if (modelId !== VOICE_SERVER_MODEL_ID) yield* local.prepare(modelId);
      }),
      stream: (request) =>
        request.model === VOICE_SERVER_MODEL_ID
          ? voiceServerStream(request)
          : local.stream(request),
    });
  }),
);
