"""Small local TF-IDF + Logistic Regression topic classifier.

This script is intentionally standalone so the desktop app does not need to
package Python. It can export conversation text from the SQLite database, train
from a labeled CSV, and predict topics for new text or database conversations.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sqlite3
from collections import Counter
from pathlib import Path
from typing import Iterable

import joblib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, classification_report
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline


CsvRow = dict[str, str]


def connect_database(path: Path) -> sqlite3.Connection:
    if not path.exists():
        raise SystemExit(f"Database not found: {path}")
    connection = sqlite3.connect(path)
    connection.row_factory = sqlite3.Row
    return connection


def fetch_conversations(db_path: Path) -> list[CsvRow]:
    query = """
        SELECT
          c.id AS conversation_id,
          COALESCE(c.title, 'Untitled conversation') AS title,
          GROUP_CONCAT(m.role || ': ' || m.content, CHAR(10) || CHAR(10)) AS text
        FROM conversations c
        JOIN source_imports si ON si.id = c.source_import_id
        LEFT JOIN messages m ON m.conversation_id = c.id
        WHERE si.status = 'imported'
        GROUP BY c.id, c.title
        HAVING LENGTH(TRIM(COALESCE(text, ''))) > 0
        ORDER BY COALESCE(c.updated_at, c.created_at, c.imported_at) DESC, c.id DESC
    """
    with connect_database(db_path) as connection:
        rows = connection.execute(query).fetchall()
    return [
        {
            "conversation_id": row["conversation_id"],
            "title": row["title"],
            "label": "",
            "text": row["text"] or "",
        }
        for row in rows
    ]


def write_csv(path: Path, rows: Iterable[CsvRow], fieldnames: list[str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("w", newline="", encoding="utf-8") as file:
        writer = csv.DictWriter(file, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({field: row.get(field, "") for field in fieldnames})


def read_labeled_rows(path: Path) -> list[CsvRow]:
    if not path.exists():
        raise SystemExit(f"Training CSV not found: {path}")
    with path.open("r", newline="", encoding="utf-8-sig") as file:
        rows = list(csv.DictReader(file))

    required = {"label", "text"}
    missing = required.difference(rows[0].keys() if rows else [])
    if missing:
        raise SystemExit(f"Training CSV is missing required columns: {', '.join(sorted(missing))}")

    labeled = [
        {
            **row,
            "label": row.get("label", "").strip(),
            "text": normalize_text(row.get("text", "")),
        }
        for row in rows
        if row.get("label", "").strip() and normalize_text(row.get("text", ""))
    ]
    if len(labeled) < 2:
        raise SystemExit("Add at least two labeled rows before training.")
    return labeled


def normalize_text(text: str) -> str:
    return " ".join(text.split())


def build_pipeline() -> Pipeline:
    return Pipeline(
        steps=[
            (
                "tfidf",
                TfidfVectorizer(
                    lowercase=True,
                    strip_accents="unicode",
                    ngram_range=(1, 2),
                    max_features=20000,
                    min_df=1,
                ),
            ),
            (
                "classifier",
                LogisticRegression(
                    max_iter=1000,
                    class_weight="balanced",
                    solver="lbfgs",
                ),
            ),
        ]
    )


def can_make_test_split(labels: list[str]) -> bool:
    counts = Counter(labels)
    class_count = len(counts)
    test_rows = math.ceil(len(labels) * 0.25)
    return class_count >= 2 and min(counts.values()) >= 2 and test_rows >= class_count


def train(args: argparse.Namespace) -> None:
    rows = read_labeled_rows(args.data)
    texts = [row["text"] for row in rows]
    labels = [row["label"] for row in rows]
    label_counts = Counter(labels)

    report: dict[str, object] = {
        "training_rows": len(rows),
        "label_counts": dict(sorted(label_counts.items())),
        "model": "TfidfVectorizer + LogisticRegression",
    }

    if len(label_counts) < 2:
        raise SystemExit("Training needs at least two different labels.")

    pipeline = build_pipeline()

    if can_make_test_split(labels):
        train_texts, test_texts, train_labels, test_labels = train_test_split(
            texts,
            labels,
            test_size=0.25,
            random_state=42,
            stratify=labels,
        )
        pipeline.fit(train_texts, train_labels)
        predictions = pipeline.predict(test_texts)
        report["test_rows"] = len(test_texts)
        report["accuracy"] = accuracy_score(test_labels, predictions)
        report["classification_report"] = classification_report(
            test_labels,
            predictions,
            zero_division=0,
            output_dict=True,
        )
    else:
        pipeline.fit(texts, labels)
        report["test_rows"] = 0
        report["accuracy"] = None
        report["note"] = "Not enough balanced labeled data for a reliable train/test split."

    args.model.parent.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipeline, args.model)

    if args.report:
        args.report.parent.mkdir(parents=True, exist_ok=True)
        args.report.write_text(json.dumps(report, indent=2), encoding="utf-8")

    print(json.dumps({"saved_model": str(args.model), **report}, indent=2))


def predict_proba_rows(model: Pipeline, rows: list[CsvRow]) -> list[CsvRow]:
    texts = [normalize_text(row["text"]) for row in rows]
    labels = model.predict(texts)
    probabilities = model.predict_proba(texts)
    classes = list(model.classes_)

    output: list[CsvRow] = []
    for row, label, row_probabilities in zip(rows, labels, probabilities):
        confidence = row_probabilities[classes.index(label)]
        output.append(
            {
                "conversation_id": row.get("conversation_id", ""),
                "title": row.get("title", ""),
                "predicted_label": str(label),
                "confidence": f"{confidence:.4f}",
            }
        )
    return output


def sync_predictions_to_db(db_path: Path, predictions: list[CsvRow], model_name: str) -> None:
    predicted_at = current_timestamp()
    with connect_database(db_path) as connection:
        connection.execute(
            """
            CREATE TABLE IF NOT EXISTS ml_topic_predictions (
              conversation_id TEXT PRIMARY KEY,
              predicted_label TEXT NOT NULL,
              confidence REAL NOT NULL,
              model_name TEXT NOT NULL,
              predicted_at TEXT NOT NULL,
              FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
            )
            """
        )
        connection.executemany(
            """
            INSERT INTO ml_topic_predictions (
              conversation_id, predicted_label, confidence, model_name, predicted_at
            ) VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(conversation_id) DO UPDATE SET
              predicted_label = excluded.predicted_label,
              confidence = excluded.confidence,
              model_name = excluded.model_name,
              predicted_at = excluded.predicted_at
            """,
            [
                (
                    row["conversation_id"],
                    row["predicted_label"],
                    float(row["confidence"]),
                    model_name,
                    predicted_at,
                )
                for row in predictions
                if row.get("conversation_id")
            ],
        )
        connection.commit()


def current_timestamp() -> str:
    from datetime import datetime, timezone

    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def predict(args: argparse.Namespace) -> None:
    if not args.model.exists():
        raise SystemExit(f"Model not found: {args.model}")
    model: Pipeline = joblib.load(args.model)

    if args.text:
        rows = [{"conversation_id": "", "title": "Input text", "text": args.text}]
        predictions = predict_proba_rows(model, rows)
        print(json.dumps(predictions[0], indent=2))
        return

    if args.db:
        rows = fetch_conversations(args.db)
        if not rows:
            raise SystemExit("No imported conversations found in the database.")
        predictions = predict_proba_rows(model, rows)
        if args.out:
            write_csv(
                args.out,
                predictions,
                ["conversation_id", "title", "predicted_label", "confidence"],
            )
        if args.sync_db:
            sync_predictions_to_db(args.db, predictions, args.model.stem)
        print(
            json.dumps(
                {
                    "predicted_rows": len(predictions),
                    "output": str(args.out) if args.out else None,
                    "synced_to_db": bool(args.sync_db),
                    "label_counts": dict(Counter(row["predicted_label"] for row in predictions)),
                },
                indent=2,
            )
        )
        return

    raise SystemExit("Provide either --text or --db for prediction.")


def export_sample(args: argparse.Namespace) -> None:
    rows = fetch_conversations(args.db)
    if not rows:
        raise SystemExit("No imported conversations found in the database.")
    write_csv(args.out, rows, ["conversation_id", "title", "label", "text"])
    print(json.dumps({"exported_rows": len(rows), "output": str(args.out)}, indent=2))


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Train a local topic classifier for Context Graph.")
    subparsers = parser.add_subparsers(dest="command", required=True)

    export_parser = subparsers.add_parser("export-sample", help="Export conversations into a label CSV.")
    export_parser.add_argument("--db", type=Path, required=True, help="Path to context_graph.sqlite.")
    export_parser.add_argument("--out", type=Path, default=Path("ml/conversation_labels.csv"))
    export_parser.set_defaults(func=export_sample)

    train_parser = subparsers.add_parser("train", help="Train the TF-IDF + Logistic Regression classifier.")
    train_parser.add_argument("--data", type=Path, required=True, help="CSV with label and text columns.")
    train_parser.add_argument("--model", type=Path, default=Path("ml/model/topic_classifier.joblib"))
    train_parser.add_argument("--report", type=Path, default=Path("ml/model/training_report.json"))
    train_parser.set_defaults(func=train)

    predict_parser = subparsers.add_parser("predict", help="Predict topics for text or imported conversations.")
    predict_parser.add_argument("--model", type=Path, default=Path("ml/model/topic_classifier.joblib"))
    predict_parser.add_argument("--text", help="Single text to classify.")
    predict_parser.add_argument("--db", type=Path, help="Path to context_graph.sqlite.")
    predict_parser.add_argument("--out", type=Path, default=Path("ml/predictions.csv"))
    predict_parser.add_argument("--sync-db", action="store_true", help="Write database predictions for the app UI.")
    predict_parser.set_defaults(func=predict)

    return parser.parse_args()


def main() -> None:
    args = parse_args()
    args.func(args)


if __name__ == "__main__":
    main()
