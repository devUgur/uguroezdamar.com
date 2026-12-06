-- Projektfabrik F1: questions to Ugur he answers with one click. kind is yes_no, choice or text (the questions
-- before this migration); options holds the answers of a choice as a JSON array.
ALTER TABLE owner_questions ADD COLUMN kind TEXT NOT NULL DEFAULT 'text';
ALTER TABLE owner_questions ADD COLUMN options TEXT;
