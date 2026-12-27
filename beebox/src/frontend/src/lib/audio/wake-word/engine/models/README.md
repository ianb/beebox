# Wake word model files

Third-party files, unchanged. Bee Box's GPLv3 does not cover them. Two are for
non-commercial use only, and the terms of the other three are unclear. The boxholder
accepted them on 2026-12-26; the issue `review-wake-word-model-licenses` goes
over them again.

| File | From | Terms | SHA-256 |
|---|---|---|---|
| `melspectrogram.onnx` | [openWakeWord v0.5.1](https://github.com/dscripka/openWakeWord/releases/tag/v0.5.1), by dscripka | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/) | `ba2b0e0f8b7b875369a2c89cb13360ff53bac436f2895cced9f479fa65eb176f` |
| `embedding_model.onnx` | the same release; a re-implementation of Google's [speech_embedding](https://tfhub.dev/google/speech_embedding/1) (Apache-2.0) | CC BY-NC-SA 4.0 | `70d164290c1d095d1d4ee149bc5e00543250a7316b59f31d056cff7bd3075c1f` |
| `ok_computer.onnx` | [wakewords collection](https://github.com/fwartner/home-assistant-wakewords-collection/tree/1ec6c2fa3d6e0e87c29605ebdf2d738620bdbf85), `en/ok_computer/ok_computer.onnx` | unclear, see below | `720098d1c0d818e558a6782513965c6275f902f83e2c74d32417a4f15778afac` |
| `hey_friday.onnx` | the same, `en/hey_friday/hey_Friday!.onnx` | unclear | `a5a51b398426db79bd4a6d058b5928bb2c0cfe946db24a974845652f00dcae57` |
| `hey_potato.onnx` | the same, `en/hey_potato/hey_potato.onnx` | unclear | `8205f0c6aca7f32ddc3214c701164a40a58eb1c5cb1dbb9ec0eada0b5c48f653` |

- **openWakeWord** puts all its included models under the non-commercial license
  "due to the inclusion of datasets with unknown or restrictive licensing as part
  of the training data".
- **The collection** has an MIT license (Copyright (c) 2023 Florian Wartner) for the whole
  repository. Its `LICENSES.md` lists these three phrases as "Unclear: no
  per-model license statement" and says not to assume commercial-use rights.

A new or changed file needs its row here, and in `ACKNOWLEDGEMENTS.md` if its source is new.
