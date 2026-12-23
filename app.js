const STORAGE_KEY = "dasibom-wrong-answers-v1";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const dateKey = (date = new Date()) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};
const formatDate = (value) => {
  const date = new Date(`${value}T00:00:00`);
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
};
const makeId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`;

function loadEntries() {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (!saved) return [];
    const parsed = JSON.parse(saved);
    return Array.isArray(parsed) ? parsed.filter((entry) =>
      entry && typeof entry.id === "string" && typeof entry.subject === "string" &&
      typeof entry.question === "string" && typeof entry.answer === "string" &&
      typeof entry.createdAt === "string" && typeof entry.dueAt === "string"
    ) : [];
  } catch (error) {
    console.error("오답 기록을 불러오지 못했습니다.", error);
    return [];
  }
}

let entries = loadEntries();
let activeView = "home";
let activeFilter = "전체";
let editingId = null;
let reviewQueue = [];
let reviewIndex = 0;
let toastTimer;
let ocrRunId = 0;
let activeOcrWorker = null;

function saveEntries() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entries));
  } catch (error) {
    console.error("오답 기록을 저장하지 못했습니다.", error);
    showToast("저장에 실패했어요. 브라우저 저장 공간을 확인해주세요.");
  }
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[char]);
}

function dueEntries() {
  const today = dateKey();
  return entries.filter((entry) => !entry.mastered && entry.dueAt <= today);
}

function showToast(message) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2600);
}

function render() {
  const due = dueEntries();
  $("#stat-total").innerHTML = `${entries.length}<span>문제</span>`;
  $("#stat-due").innerHTML = `${due.length}<span>문제</span>`;
  $("#stat-mastered").innerHTML = `${entries.filter((entry) => entry.mastered).length}<span>문제</span>`;
  $("#hero-due-count").textContent = due.length;
  $("#nav-note-count").textContent = entries.length;
  $("#nav-due-count").textContent = due.length;
  $("#hero-description").textContent = due.length
    ? `오늘은 ${due.length}문제만큼 기억을 단단하게 만들 시간이에요.`
    : "복습할 문제가 생기면 여기에 모아둘게요.";
  renderRecent();
  renderNotes();
  renderReview();
}

function noteMarkup(entry, compact = false) {
  const dueText = entry.mastered ? "완료" : entry.dueAt <= dateKey() ? "복습 예정" : `${formatDate(entry.dueAt)} 복습`;
  const dueClass = entry.mastered || entry.dueAt > dateKey() ? "due-tag future" : "due-tag";
  return `<article class="note-card">
    <div class="note-mark">${entry.mastered ? "✓" : "✳"}</div>
    <div class="note-main">
      <div class="note-info"><span class="subject-pill">${escapeHtml(entry.subject)}</span><span class="note-date">${formatDate(entry.createdAt)} 기록</span></div>
      <div class="note-question">${escapeHtml(entry.question)}</div>
      ${compact ? "" : `<div class="note-answer-preview">${escapeHtml(entry.answer)}</div>`}
    </div>
    <div class="note-side"><span class="${dueClass}">${dueText}</span>${compact ? "" : `<div class="note-actions"><button class="icon-button edit-entry" data-id="${escapeHtml(entry.id)}" aria-label="오답 수정">✎</button><button class="icon-button delete-entry" data-id="${escapeHtml(entry.id)}" aria-label="오답 삭제">×</button></div>`}</div>
  </article>`;
}

function renderRecent() {
  const recent = [...entries].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 3);
  $("#recent-list").innerHTML = recent.length
    ? recent.map((entry) => noteMarkup(entry, true)).join("")
    : `<div class="empty-state"><div class="empty-illustration">📝</div><h3>첫 오답을 기록해볼까요?</h3><p>틀렸던 문제와 정답을 적어두면<br />다음엔 꼭 맞힐 수 있도록 도와드릴게요.</p><button class="button button-primary" data-action="add">오답 기록하기 <span>→</span></button></div>`;
}

function renderNotes() {
  const subjects = [...new Set(entries.map((entry) => entry.subject))].sort((a, b) => a.localeCompare(b, "ko"));
  const filters = ["전체", ...subjects, "완료"];
  if (!filters.includes(activeFilter)) activeFilter = "전체";
  $("#filter-row").innerHTML = filters.map((filter) =>
    `<button class="filter-chip ${filter === activeFilter ? "active" : ""}" data-filter="${escapeHtml(filter)}">${escapeHtml(filter)}</button>`
  ).join("");

  const query = $("#search-input").value.trim().toLocaleLowerCase("ko");
  const sort = $("#sort-select").value;
  let visible = entries.filter((entry) => {
    const matchesFilter = activeFilter === "전체" ||
      (activeFilter === "완료" ? entry.mastered : entry.subject === activeFilter);
    const searchable = `${entry.subject} ${entry.question} ${entry.answer}`.toLocaleLowerCase("ko");
    return matchesFilter && searchable.includes(query);
  });
  if (sort === "due") visible.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  else if (sort === "oldest") visible.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  else visible.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  $("#list-summary").textContent = activeFilter === "전체" ? "모든 오답" : activeFilter === "완료" ? "복습 완료" : activeFilter;
  $("#list-count").textContent = `${visible.length}개`;
  $("#notes-list").innerHTML = visible.length
    ? visible.map((entry) => noteMarkup(entry)).join("")
    : `<div class="empty-state"><div class="empty-illustration">${entries.length ? "🔎" : "📚"}</div><h3>${entries.length ? "검색 결과가 없어요" : "아직 기록한 오답이 없어요"}</h3><p>${entries.length ? "다른 키워드나 과목으로 찾아보세요." : "첫 오답을 기록하고 나만의 복습 노트를 만들어보세요."}</p>${entries.length ? "" : '<button class="button button-primary" data-action="add">오답 기록하기 <span>→</span></button>'}</div>`;
}

function renderReview() {
  const due = dueEntries();
  $("#review-empty").classList.toggle("hidden", due.length > 0);
  $("#review-panel").classList.toggle("hidden", due.length === 0);
  if (!due.length) return;
  if (!reviewQueue.length || reviewQueue[reviewIndex] !== due[0]?.id) {
    reviewQueue = due.map((entry) => entry.id);
    reviewIndex = 0;
  }
  const current = entries.find((entry) => entry.id === reviewQueue[reviewIndex]);
  if (!current) return;
  $("#review-subject").textContent = current.subject;
  $("#review-date").textContent = `${formatDate(current.createdAt)} 기록`;
  $("#review-question").textContent = current.question;
  $("#review-answer-text").textContent = current.answer;
  $("#review-progress-label").textContent = `오늘 복습 ${due.length}문제`;
  $("#review-progress-count").textContent = `${reviewIndex + 1} / ${reviewQueue.length}`;
  $("#review-progress-bar").style.width = `${Math.round((reviewIndex / reviewQueue.length) * 100)}%`;
  $("#review-answer").classList.add("hidden");
  $("#flash-actions").classList.remove("hidden");
  $("#flash-rating").classList.add("hidden");
}

function setView(view) {
  activeView = view;
  $$(".view").forEach((section) => section.classList.toggle("active", section.id === `${view}-view`));
  $$(".nav-item").forEach((button) => button.classList.toggle("active", button.dataset.view === view));
  $("#breadcrumb-current").textContent = { home: "대시보드", notes: "오답 노트", review: "오늘의 복습" }[view];
  if (view === "review") renderReview();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function openEntry(entry = null) {
  editingId = entry?.id ?? null;
  $("#entry-form").reset();
  $("#ocr-status").textContent = "이미지는 이 기기에서 처리돼요. 선택하면 문제와 해설을 자동으로 읽어요.";
  $("#ocr-status").classList.remove("error");
  $("#ocr-progress").classList.add("hidden");
  $("#form-title").textContent = editingId ? "오답 수정하기" : "오답 기록하기";
  $("#save-entry").textContent = editingId ? "수정 내용 저장" : "기록 저장하기";
  if (entry) {
    $("#entry-subject").value = entry.subject;
    $("#entry-question").value = entry.question;
    $("#entry-answer").value = entry.answer;
  }
  $("#entry-dialog").showModal();
  $("#entry-subject").focus();
}

function splitOcrText(text) {
  const lines = text.replace(/\r/g, "").split("\n").map((line) => line.trim()).filter(Boolean);
  const answerHeading = /^\s*(?:\[|【|<)?\s*(?:정답(?:\s*(?:및|과)\s*해설)?|해설|풀이|해답|answer|explanation|solution)\s*(?:\]|】|>)?\s*(?::|：|-|$)/i;
  const answerIndex = lines.findIndex((line) => answerHeading.test(line));
  const questionLines = (answerIndex < 0 ? lines : lines.slice(0, answerIndex))
    .join("\n")
    .replace(/^\s*(?:문제|질문)\s*[:：.)-]?\s*/i, "")
    .trim();
  const answerLines = answerIndex < 0 ? [] : lines.slice(answerIndex);
  return {
    question: questionLines,
    answer: answerLines.join("\n").trim(),
  };
}

async function recognizeImage(file) {
  if (!file.type.startsWith("image/")) {
    $("#ocr-status").textContent = "이미지 파일을 선택해주세요.";
    $("#ocr-status").classList.add("error");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    $("#ocr-status").textContent = "이미지는 10MB 이하만 사용할 수 있어요.";
    $("#ocr-status").classList.add("error");
    return;
  }
  if (!globalThis.Tesseract?.createWorker) {
    $("#ocr-status").textContent = "문자 인식 기능을 불러오지 못했어요. 인터넷 연결을 확인해주세요.";
    $("#ocr-status").classList.add("error");
    return;
  }

  const runId = ++ocrRunId;
  const input = $("#entry-image");
  const saveButton = $("#save-entry");
  input.disabled = true;
  saveButton.disabled = true;
  $("#ocr-status").classList.remove("error");
  $("#ocr-status").textContent = "이미지에서 글자를 읽고 있어요. 첫 사용은 잠시 더 걸릴 수 있어요.";
  $("#ocr-progress").classList.remove("hidden");
  $("#ocr-progress-bar").style.width = "0%";

  try {
    const worker = await globalThis.Tesseract.createWorker("kor+eng", 1, {
      logger: (message) => {
        if (runId !== ocrRunId) return;
        if (message.status === "recognizing text") {
          $("#ocr-progress-bar").style.width = `${Math.round((message.progress || 0) * 100)}%`;
        }
      },
    });
    if (runId !== ocrRunId) {
      await worker.terminate();
      return;
    }
    activeOcrWorker = worker;
    const { data } = await worker.recognize(file);
    if (runId !== ocrRunId) return;

    const result = splitOcrText(data.text || "");
    if (!result.question && !result.answer) {
      $("#ocr-status").textContent = "글자를 찾지 못했어요. 더 선명한 이미지로 다시 시도해주세요.";
      $("#ocr-status").classList.add("error");
      return;
    }
    if (result.question) $("#entry-question").value = result.question.slice(0, 1000);
    if (result.answer) $("#entry-answer").value = result.answer.slice(0, 2000);
    $("#ocr-status").textContent = result.answer
      ? "문제와 정답·해설을 입력했어요. 저장 전에 내용을 확인해주세요."
      : "문제를 입력했어요. 정답·해설은 자동으로 구분되지 않아 직접 확인해주세요.";
    $("#ocr-progress-bar").style.width = "100%";
  } catch (error) {
    if (runId !== ocrRunId) return;
    console.error("이미지 문자 인식에 실패했습니다.", error);
    $("#ocr-status").textContent = "이미지를 읽지 못했어요. 다시 시도하거나 직접 입력해주세요.";
    $("#ocr-status").classList.add("error");
  } finally {
    if (runId === ocrRunId) {
      const worker = activeOcrWorker;
      activeOcrWorker = null;
      if (worker) await worker.terminate();
      input.disabled = false;
      saveButton.disabled = false;
    }
  }
}

function startReview() {
  const due = dueEntries();
  if (!due.length) {
    setView("review");
    return;
  }
  reviewQueue = due.map((entry) => entry.id);
  reviewIndex = 0;
  setView("review");
  renderReview();
}

function recordRating(rating) {
  const id = reviewQueue[reviewIndex];
  const entry = entries.find((item) => item.id === id);
  if (!entry) {
    render();
    return;
  }
  const today = new Date();
  if (rating === "easy") {
    entry.reviewCount = (entry.reviewCount || 0) + 1;
    if (entry.reviewCount >= 3) {
      entry.mastered = true;
      entry.dueAt = dateKey();
      showToast("잘했어요! 이 문제를 내 것으로 만들었어요 ✨");
    } else {
      const intervalDays = entry.reviewCount === 1 ? 3 : 7;
      today.setDate(today.getDate() + intervalDays);
      entry.dueAt = dateKey(today);
      showToast(`${intervalDays}일 뒤에 다시 복습할게요!`);
    }
  } else {
    entry.reviewCount = 0;
    today.setDate(today.getDate() + 1);
    entry.dueAt = dateKey(today);
    showToast("괜찮아요. 내일 다시 만나봐요 💪");
  }
  saveEntries();
  reviewQueue.splice(reviewIndex, 1);
  if (reviewIndex >= reviewQueue.length) reviewIndex = 0;
  render();
}

$("#today-label").textContent = new Intl.DateTimeFormat("ko-KR", { year: "numeric", month: "long", day: "numeric", weekday: "short" }).format(new Date());
$$(".nav-item").forEach((button) => button.addEventListener("click", () => setView(button.dataset.view)));
$("#open-add").addEventListener("click", () => openEntry());
$("#open-add-notes").addEventListener("click", () => openEntry());
$("#review-add").addEventListener("click", () => openEntry());
$("#start-review").addEventListener("click", startReview);
$$("[data-go]").forEach((button) => button.addEventListener("click", () => setView(button.dataset.go)));
$("#close-entry").addEventListener("click", () => $("#entry-dialog").close());
$("#entry-dialog").addEventListener("click", (event) => {
  if (event.target === $("#entry-dialog")) $("#entry-dialog").close();
});
$("#entry-dialog").addEventListener("close", () => {
  ocrRunId++;
  const worker = activeOcrWorker;
  activeOcrWorker = null;
  $("#entry-image").disabled = false;
  $("#save-entry").disabled = false;
  $("#ocr-progress").classList.add("hidden");
  if (worker) worker.terminate().catch((error) => console.error("문자 인식을 종료하지 못했습니다.", error));
});
$("#entry-image").addEventListener("change", (event) => {
  const file = event.currentTarget.files?.[0];
  if (file) recognizeImage(file);
});
$("#entry-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const formData = new FormData(event.currentTarget);
  const subject = String(formData.get("subject")).trim();
  const question = String(formData.get("question")).trim();
  const answer = String(formData.get("answer")).trim();
  if (!subject || !question || !answer) return;
  if (editingId) {
    const entry = entries.find((item) => item.id === editingId);
    if (entry) Object.assign(entry, { subject, question, answer });
    showToast("오답을 수정했어요.");
  } else {
    entries.unshift({ id: makeId(), subject, question, answer, createdAt: dateKey(), dueAt: dateKey(), reviewCount: 0, mastered: false });
    showToast("오답을 기록했어요. 오늘 복습에 추가했어요!");
  }
  saveEntries();
  $("#entry-dialog").close();
  render();
});
$("#search-input").addEventListener("input", renderNotes);
$("#sort-select").addEventListener("change", renderNotes);
$("#filter-row").addEventListener("click", (event) => {
  const button = event.target.closest("[data-filter]");
  if (!button) return;
  activeFilter = button.dataset.filter;
  renderNotes();
});
$("#notes-list").addEventListener("click", (event) => {
  const editButton = event.target.closest(".edit-entry");
  const deleteButton = event.target.closest(".delete-entry");
  if (editButton) {
    const entry = entries.find((item) => item.id === editButton.dataset.id);
    if (entry) openEntry(entry);
  }
  if (deleteButton) {
    const entry = entries.find((item) => item.id === deleteButton.dataset.id);
    if (!entry || !window.confirm(`"${entry.question.slice(0, 45)}" 오답을 삭제할까요?`)) return;
    entries = entries.filter((item) => item.id !== entry.id);
    reviewQueue = reviewQueue.filter((id) => id !== entry.id);
    saveEntries();
    render();
    showToast("오답을 삭제했어요.");
  }
});
$("#notes-list").addEventListener("click", (event) => {
  if (event.target.closest('[data-action="add"]')) openEntry();
});
$("#recent-list").addEventListener("click", (event) => {
  if (event.target.closest('[data-action="add"]')) openEntry();
});
$("#reveal-answer").addEventListener("click", () => {
  $("#review-answer").classList.remove("hidden");
  $("#flash-actions").classList.add("hidden");
  $("#flash-rating").classList.remove("hidden");
});
$("#flash-rating").addEventListener("click", (event) => {
  const button = event.target.closest("[data-rating]");
  if (button) recordRating(button.dataset.rating);
});
document.addEventListener("keydown", (event) => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    setView("notes");
    $("#search-input").focus();
  }
});

render();
