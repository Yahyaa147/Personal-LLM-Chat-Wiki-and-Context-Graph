# Local ML Topic Classifier

This folder contains a small optional scikit-learn layer for the school project.
It trains a local topic classifier from imported Context Graph conversations.

The model is intentionally simple:

```text
Conversation text -> TfidfVectorizer -> LogisticRegression -> predicted topic
```

It does not replace RAG or embeddings. RAG answers questions from source chunks.
This classifier learns from labels you provide and predicts a topic/category for
other conversations.

## Setup

Create a Python environment and install the ML dependency:

```bash
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r ml\requirements.txt
```

## Training Data

The classifier needs labels. First export a CSV template from the app database:

```bash
python ml\topic_classifier.py export-sample --db path\to\context_graph.sqlite --out ml\conversation_labels.csv
```

Then open `ml\conversation_labels.csv` and fill the `label` column. Example
labels can be simple school-project categories:

```text
coding
school
research
planning
personal
```

You do not need to label every row. The training command ignores empty labels.
For a useful demo, label at least 10-20 conversations if possible, with at least
2 labels per category.

## Train

```bash
python ml\topic_classifier.py train --data ml\conversation_labels.csv --model ml\model\topic_classifier.joblib --report ml\model\training_report.json
```

The script saves:

- `ml\model\topic_classifier.joblib`: trained scikit-learn pipeline
- `ml\model\training_report.json`: labels, counts, and accuracy when enough data exists

## Predict

Predict a single text:

```bash
python ml\topic_classifier.py predict --model ml\model\topic_classifier.joblib --text "I need help building a React component"
```

Predict topics for all imported conversations in a database:

```bash
python ml\topic_classifier.py predict --model ml\model\topic_classifier.joblib --db path\to\context_graph.sqlite --out ml\predictions.csv
```

Sync those predictions into the app's SQLite database so the ML Topics screen can display them:

```bash
python ml\topic_classifier.py predict --model ml\model\topic_classifier.joblib --db path\to\context_graph.sqlite --out ml\predictions.csv --sync-db
```

The prediction CSV contains:

```text
conversation_id,title,predicted_label,confidence
```

## Where Training Happens

Training happens locally on your computer when you run the `train` command. The
script reads conversation text and your labels, trains the TF-IDF + Logistic
Regression model in memory, then writes the saved model to `ml\model`.

No cloud service is used for this ML layer.
