# Uppercase resume comparison

Both runs used the fictional `full-match-job.json` posting and a mock database. The PDF files have the same 16 visible text segments except for letter case.

## Before case normalization

| Result | Original resume | All-uppercase resume |
| --- | ---: | ---: |
| Match score | 100% | 97% |
| Requirement coverage | 100% | 96.6% |
| Whole-resume cosine similarity | 0.914 | 0.919 |
| Requirements labeled covered | 3 of 3 | 3 of 3 |
| First requirement cosine similarity | 0.858 | 0.833 |

The parser retained the uppercase wording in the extracted skills and duties. The first requirement still passed the covered threshold, but its calibrated scoring credit fell below 100%, which lowered the final score.

## After case normalization in the local code

| Result | Original resume | All-uppercase resume |
| --- | ---: | ---: |
| Match score | 98% | 98% |
| Requirement coverage | 97.1% | 97.1% |
| Whole-resume cosine similarity | 0.915 | 0.915 |
| Requirement similarities | 0.835, 0.877, 0.882 | 0.835, 0.877, 0.882 |

The displayed resume data keeps its original capitalization; only the text sent to Gemini embeddings is normalized. These results are from controlled runs with a mock database. Deploy the backend and re-embed stored jobs and resumes before expecting the live app to behave the same way.
