### Added

- Emphasis marks can carry a label: `{mark:ID|label=sum of the weights}` in the script shows a short text beside the target, for example to say what a term of an equation stands for (format §8.5, new in 1.1). It goes with any effect, finds a free place by itself, is not spoken and never makes audio stale. Labels shown at the end of a slide are printed. The quality check reports labels that are empty, too long, gone too soon or over other text (`markLabelEmpty`, `markLabelLong`, `markLabelLaser`, `markLabelPlace`), and unknown options such as `note=` (`markOption`).
