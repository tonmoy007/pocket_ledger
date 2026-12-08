---
name: offline-speech-recognition
description: Integrate and evaluate PocketLedger's on-device multilingual speech-to-text using whisper.rn, expo-audio, and local model assets. Use for microphone, audio, STT, or voice workflow changes.
---

# Offline Speech Recognition

## Mission
Provide on-device speech transcription for Bangla, English, and Banglish voice expense entry, with clear failure handling and no remote audio processing.

## Integration sequence
1. Inspect Expo SDK, React Native version, native build setup, and installed `whisper.rn` version.
2. Verify current package documentation, supported platforms, model formats, and native build requirements.
3. Build a minimal Android and iOS spike before integrating application logic.
4. Confirm model load, audio capture, transcription, interruption, and cleanup on physical devices.
5. Wrap the library in a `SpeechRecognizer` adapter so the rest of the app is vendor-independent.
6. Integrate the adapter with the voice feature only after the spike passes.

## Audio workflow
- Request microphone permission only when the user starts voice entry.
- Show recording state and elapsed time.
- Handle denied permission, no input, silence, interruption, call/audio-session conflict, cancellation, and app backgrounding.
- Set reasonable maximum recording duration and file size.
- Clean up temporary audio files after processing unless the user explicitly chooses to retain them.
- Never upload audio or transcript content.

## Model selection
Benchmark candidate Whisper model sizes on representative Android and iOS devices. Evaluate:
- Bangla transcription quality
- English transcription quality
- Banglish robustness
- latency
- peak memory
- model storage footprint
- battery impact
- cold-start time

Do not assume a model is suitable based only on desktop results. Record the exact model, quantization, license, source, and benchmark results.

## Output contract
Speech recognition returns transcription metadata, not a transaction:
- transcript text
- detected/selected language when available
- duration
- recognizer/model identifier
- error or status

A separate intent parser extracts a transaction candidate. Do not combine transcription and financial persistence.

## UX
Show transcript before save. Let users correct transcription and extracted fields. If transcription is empty, uncertain, or incomplete, offer retry or manual entry. Never save directly from raw speech output.

## Performance and reliability
- Avoid blocking the JS thread.
- Release native resources deterministically.
- Prevent concurrent microphone sessions.
- Handle low-memory and model-load failures.
- Avoid loading large models repeatedly if safe caching is supported by the library.
- Keep manual entry available if STT fails.

## Tests
Use a fixed, consented test corpus with Bangla, English, Banglish, numerals, currency terms, noise, silence, and ambiguous amounts. Measure transcription quality and end-to-end amount extraction separately.

## Definition of done
Offline transcription works on physical Android and iOS devices, failure states are recoverable, model/license details are documented, and no audio leaves the device.
