### Fixed

- In the editor's Audio panel, making audio for several steps at once (残りの音声を作る / 音声を更新, AI voice on this PC, or the Google Colab export) replaced a teacher's recording with AI voice when the script of that step had changed after it was recorded. Recorded steps are now left out of these actions: the panel says how many recorded steps have a changed script and that they are kept, and the teacher can record again or choose the step and remake it there. Importing audio from Colab also keeps a recording, even from a ZIP exported by an earlier version (format spec §5.2, handoff #166).
