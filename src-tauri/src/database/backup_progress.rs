use std::collections::{BTreeMap, HashMap, HashSet};

use serde::{Deserialize, Serialize};
use serde_json::Value;

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PracticeProgress {
    pub active: Option<Value>,
    pub parked: Vec<Value>,
    pub positions: BTreeMap<String, i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DraftPreview {
    active: bool,
    mode: String,
    answered: usize,
    questions: usize,
    resume_question: usize,
    saved_position: bool,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingPracticeRestore {
    pub receipt: String,
    pub progress: PracticeProgress,
}

fn answered(value: Option<&Value>) -> bool {
    value.is_some_and(|value| {
        let nonempty = |text: &Value| text.as_str().is_some_and(|text| !text.trim().is_empty());
        nonempty(value) || value.as_array().is_some_and(|values| values.iter().any(nonempty))
    })
}

impl PracticeProgress {
    pub(super) fn preview(&self) -> Result<Vec<DraftPreview>, String> {
        let invalid = || "备份中的暂存练习格式无效".to_owned();
        let mut keys = HashSet::new();
        let mut previews = Vec::new();
        for (draft, active) in self.active.iter().map(|draft| (draft, true))
            .chain(self.parked.iter().map(|draft| (draft, false)))
        {
            let key = draft["clock"]["attemptKey"].as_str()
                .filter(|key| !key.trim().is_empty() && key.len() <= 256)
                .ok_or_else(invalid)?;
            if !keys.insert(key) || !draft["clock"]["startedAt"].is_number() {
                return Err(invalid());
            }
            let questions = draft["questions"].as_array().filter(|questions| !questions.is_empty())
                .ok_or_else(invalid)?;
            let user_answers = draft["userAnswers"].as_object().ok_or_else(invalid)?;
            if !user_answers.values().all(|answer| {
                answer.is_string()
                    || answer.as_array().is_some_and(|parts| parts.iter().all(Value::is_string))
            }) {
                return Err(invalid());
            }
            let timed = !draft["config"].is_null();
            if timed && (!active || !draft["deadline"].is_number()
                || !draft["config"]["bankIds"].is_array() || !draft["config"]["minutes"].is_number())
            {
                return Err(invalid());
            }
            if !active && !draft["pausedAt"].is_number() {
                return Err(invalid());
            }
            if !draft["flagged"].is_array() || !draft["checkedIds"].is_array()
                || !draft["answerTimes"].is_object() || !draft["selfAssessmentDrafts"].is_object()
            {
                return Err(invalid());
            }
            let mode = draft["mode"].as_str()
                .filter(|mode| matches!(*mode, "ordered" | "random" | "study" | "wrong" | "review"))
                .ok_or_else(invalid)?;
            let mut question_positions = HashMap::new();
            let mut first_unanswered = None;
            let mut answered_count = 0;
            for (index, question) in questions.iter().enumerate() {
                let id = question["id"].as_i64().filter(|id| *id > 0).ok_or_else(invalid)?;
                if question_positions.insert(id, index + 1).is_some()
                    || !question["bankId"].as_i64().is_some_and(|id| id > 0)
                    || !question["content"].is_string() || !question["answer"].is_string()
                    || !matches!(question["type"].as_str(), Some("single" | "multiple" | "boolean" | "fill" | "short" | "coding"))
                {
                    return Err(invalid());
                }
                if answered(user_answers.get(&id.to_string())) {
                    answered_count += 1;
                } else {
                    first_unanswered.get_or_insert(index + 1);
                }
            }
            let saved_position = self.positions.get(key)
                .map(|id| question_positions.get(id).copied().ok_or_else(invalid)).transpose()?;
            previews.push(DraftPreview {
                active,
                mode: if timed { "exam".into() } else { mode.to_owned() },
                answered: answered_count,
                questions: questions.len(),
                resume_question: saved_position.or(first_unanswered).unwrap_or(1),
                saved_position: saved_position.is_some(),
            });
        }
        if self.positions.keys().any(|key| !keys.contains(key.as_str())) {
            return Err(invalid());
        }
        Ok(previews)
    }
}
