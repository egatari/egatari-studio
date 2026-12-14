### Fixed

- A language span (`{lang:…|…}`) whose tag repeats a variant or an extension letter, such as `de-CH-1901-1901` or `en-a-bbb-a-ccc`, is now an error in the quality check, as RFC 5646 requires. Reading the audio back from Colab checks the languages in `recipe.voices` with the same rule as the quality check; before, it used a looser pattern
