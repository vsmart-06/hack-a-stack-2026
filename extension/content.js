// Remembrall content script — session UI + quiz overlay (capture runs in offscreen.js)

let sessionActive = false;
let lectureVideo = null;
let videoPlaybackCleanup = null;

const sessionIndicator = ensureSessionIndicator();
const stopButton = ensureStopButton();

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type === "PING") {
    sendResponse({ ok: true });
    return;
  }

  if (message.type === "SESSION_STARTED") {
    sessionActive = true;
    sessionIndicator.classList.add("active");
    sessionIndicator.textContent = "Session Active";
    stopButton.classList.add("active");
    setupVideoPlaybackSync();
    sendResponse({ ok: true });
    return;
  }

  if (message.type === "SESSION_STOPPED") {
    stopLocalUi();
    sendResponse({ ok: true });
    return;
  }

  if (message.type === "SHOW_QUIZ" && Array.isArray(message.questions)) {
    showQuizOverlay(message.questions);
    sendResponse({ ok: true });
    return;
  }
});

stopButton.addEventListener("click", () => {
  chrome.runtime.sendMessage({ type: "STOP_SESSION" });
  stopLocalUi();
});

function stopLocalUi() {
  sessionActive = false;
  teardownVideoPlaybackSync();
  sessionIndicator.classList.remove("active");
  stopButton.classList.remove("active");
  dismissQuizOverlay(null);
}

function findLectureVideo() {
  const youtubeMain = document.querySelector("video.html5-main-video");
  if (youtubeMain) return youtubeMain;

  const videos = [...document.querySelectorAll("video")];
  if (videos.length === 0) return null;

  return videos.reduce((best, video) => {
    const area = (video.videoWidth || video.clientWidth) * (video.videoHeight || video.clientHeight);
    const bestArea =
      (best.videoWidth || best.clientWidth) * (best.videoHeight || best.clientHeight);
    return area > bestArea ? video : best;
  }, videos[0]);
}

function pauseLectureVideo() {
  try {
    const video = findLectureVideo() || document.querySelector("video");
    video?.pause();
  } catch {
    // Silent fallback when no video or pause is blocked
  }
}

function playLectureVideo() {
  try {
    const video = findLectureVideo() || document.querySelector("video");
    const result = video?.play();
    if (result && typeof result.catch === "function") {
      result.catch(() => {});
    }
  } catch {
    // Silent fallback when no video or play is blocked
  }
}

function setFrameStreamPaused(paused) {
  chrome.runtime.sendMessage({
    type: paused ? "PAUSE_FRAME_STREAM" : "RESUME_FRAME_STREAM",
  });
}

function setupVideoPlaybackSync() {
  teardownVideoPlaybackSync();

  lectureVideo = findLectureVideo();
  if (!lectureVideo) return;

  const onPlay = () => setFrameStreamPaused(false);
  const onPause = () => setFrameStreamPaused(true);

  lectureVideo.addEventListener("play", onPlay);
  lectureVideo.addEventListener("pause", onPause);

  videoPlaybackCleanup = () => {
    lectureVideo.removeEventListener("play", onPlay);
    lectureVideo.removeEventListener("pause", onPause);
  };

  setFrameStreamPaused(lectureVideo.paused);
}

function teardownVideoPlaybackSync() {
  if (videoPlaybackCleanup) {
    videoPlaybackCleanup();
    videoPlaybackCleanup = null;
  }
  lectureVideo = null;
}

function dismissQuizOverlay(overlayEl) {
  const overlay = overlayEl || document.getElementById("remembrall-overlay");
  if (!overlay) return;
  playLectureVideo();
  overlay.remove();
}

function ensureSessionIndicator() {
  let el = document.getElementById("remembrall-session-indicator");
  if (!el) {
    el = document.createElement("div");
    el.id = "remembrall-session-indicator";
    document.documentElement.appendChild(el);
  }
  return el;
}

function ensureStopButton() {
  let el = document.getElementById("remembrall-stop-btn");
  if (!el) {
    el = document.createElement("button");
    el.id = "remembrall-stop-btn";
    el.type = "button";
    el.textContent = "Stop Session";
    document.documentElement.appendChild(el);
  }
  return el;
}

function showQuizOverlay(questions) {
  document.getElementById("remembrall-overlay")?.remove();
  pauseLectureVideo();

  const overlay = document.createElement("div");
  overlay.id = "remembrall-overlay";

  const card = document.createElement("div");
  card.className = "remembrall-card";
  card.addEventListener("click", (event) => event.stopPropagation());

  const skipConfirm = document.createElement("div");
  skipConfirm.className = "remembrall-skip-confirm hidden";

  const skipConfirmText = document.createElement("p");
  skipConfirmText.textContent = "Skip this quiz?";

  const skipConfirmActions = document.createElement("div");
  skipConfirmActions.className = "remembrall-skip-confirm-actions";

  const skipYesBtn = document.createElement("button");
  skipYesBtn.type = "button";
  skipYesBtn.className = "remembrall-btn";
  skipYesBtn.textContent = "Yes";

  const skipNoBtn = document.createElement("button");
  skipNoBtn.type = "button";
  skipNoBtn.className = "remembrall-btn secondary";
  skipNoBtn.textContent = "No";

  skipConfirmActions.append(skipYesBtn, skipNoBtn);
  skipConfirm.append(skipConfirmText, skipConfirmActions);

  const cardContent = document.createElement("div");
  cardContent.className = "remembrall-card-content";

  const brand = document.createElement("div");
  brand.className = "remembrall-brand";
  brand.innerHTML = "<h1>Remembrall</h1>";

  const pauseIntro = document.createElement("div");
  pauseIntro.className = "remembrall-pause-intro";

  const pauseHeading = document.createElement("h2");
  pauseHeading.className = "remembrall-pause-heading";
  pauseHeading.textContent = "⏸ Pause your lecture";

  const pauseSubline = document.createElement("p");
  pauseSubline.className = "remembrall-pause-subline";
  pauseSubline.textContent = "Take 2 minutes to check your understanding";

  const startQuizBtn = document.createElement("button");
  startQuizBtn.type = "button";
  startQuizBtn.className = "remembrall-btn";
  startQuizBtn.textContent = "Let's go";

  pauseIntro.append(pauseHeading, pauseSubline, startQuizBtn);

  const quizSection = document.createElement("div");
  quizSection.className = "remembrall-quiz-section";
  quizSection.hidden = true;

  const progress = document.createElement("p");
  progress.className = "remembrall-progress";

  const questionEl = document.createElement("h2");
  questionEl.className = "remembrall-question";

  const optionsEl = document.createElement("div");
  optionsEl.className = "remembrall-options";

  const explanationEl = document.createElement("div");
  explanationEl.className = "remembrall-explanation";
  explanationEl.style.display = "none";

  const reviewSection = document.createElement("div");
  reviewSection.className = "remembrall-review-section";
  reviewSection.hidden = true;

  const actions = document.createElement("div");
  actions.className = "remembrall-actions";

  const nextBtn = document.createElement("button");
  nextBtn.type = "button";
  nextBtn.className = "remembrall-btn";
  nextBtn.textContent = "Next Question";
  nextBtn.style.display = "none";
  actions.appendChild(nextBtn);

  quizSection.append(progress, questionEl, optionsEl, explanationEl, reviewSection, actions);
  cardContent.append(brand, pauseIntro, quizSection);
  card.append(skipConfirm, cardContent);
  overlay.appendChild(card);

  const skipBtn = document.createElement("button");
  skipBtn.type = "button";
  skipBtn.className = "remembrall-skip";
  skipBtn.textContent = "Skip Quiz";
  skipBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    dismissQuizOverlay(overlay);
  });
  overlay.appendChild(skipBtn);

  overlay.addEventListener("click", () => showSkipConfirm());
  overlay.addEventListener("wheel", (e) => e.stopPropagation(), { passive: false });
  overlay.addEventListener("touchmove", (e) => e.preventDefault(), { passive: false });

  document.documentElement.appendChild(overlay);

  let index = 0;
  let score = 0;
  let answered = false;
  let quizStarted = false;
  let showingSkipConfirm = false;
  let showingReview = false;
  const answers = [];

  const showSkipConfirm = () => {
    showingSkipConfirm = true;
    skipConfirm.classList.remove("hidden");
    cardContent.classList.add("hidden");
    skipBtn.hidden = true;
  };

  const hideSkipConfirm = () => {
    showingSkipConfirm = false;
    skipConfirm.classList.add("hidden");
    cardContent.classList.remove("hidden");
    skipBtn.hidden = false;
  };

  skipYesBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    dismissQuizOverlay(overlay);
  });

  skipNoBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    hideSkipConfirm();
  });

  const renderPauseIntro = () => {
    pauseIntro.hidden = false;
    quizSection.hidden = true;
    skipBtn.hidden = false;
  };

  const beginQuiz = () => {
    quizStarted = true;
    pauseIntro.hidden = true;
    quizSection.hidden = false;
    renderQuestion();
  };

  startQuizBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    beginQuiz();
  });

  const showQuestionView = () => {
    questionEl.hidden = false;
    optionsEl.hidden = false;
    reviewSection.hidden = true;
  };

  const renderQuestion = () => {
    showingReview = false;
    answered = false;
    showQuestionView();
    explanationEl.style.display = "none";
    nextBtn.style.display = "none";
    optionsEl.innerHTML = "";

    if (index >= questions.length) {
      renderReviewAnswers();
      return;
    }

    const q = questions[index];
    progress.textContent = `Question ${index + 1} of ${questions.length}`;
    questionEl.textContent = q.question;

    q.options.forEach((optionText) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "remembrall-option";
      btn.textContent = optionText;

      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        if (answered) return;
        answered = true;

        const letter = optionText.trim().charAt(0).toUpperCase();
        const correctLetter = String(q.correct || "").trim().charAt(0).toUpperCase();
        const isCorrect = letter === correctLetter;

        optionsEl.querySelectorAll(".remembrall-option").forEach((opt) => {
          opt.disabled = true;
          const optLetter = opt.textContent.trim().charAt(0).toUpperCase();
          if (optLetter === correctLetter) opt.classList.add("correct");
          if (opt === btn && optLetter !== correctLetter) opt.classList.add("incorrect");
        });

        if (isCorrect) score += 1;

        const correctOption =
          q.options.find(
            (opt) => opt.trim().charAt(0).toUpperCase() === correctLetter
          ) || "";

        answers[index] = {
          question: q.question,
          selected: optionText,
          correct: correctOption,
          explanation: q.explanation || "",
          isCorrect,
        };

        explanationEl.textContent = q.explanation || "";
        explanationEl.style.display = "block";
        nextBtn.style.display = "inline-block";
        nextBtn.textContent =
          index === questions.length - 1 ? "Review Answers" : "Next Question";
      });

      optionsEl.appendChild(btn);
    });
  };

  const renderReviewAnswers = () => {
    console.log("Review answers:", answers);
    showingReview = true;

    questionEl.hidden = true;
    optionsEl.hidden = true;
    explanationEl.style.display = "none";
    reviewSection.hidden = false;
    reviewSection.innerHTML = "";

    progress.textContent = `Score: ${score}/${questions.length}`;

    answers.forEach((entry, answerIndex) => {
      if (!entry) return;

      const item = document.createElement("div");
      item.className = `remembrall-review-item ${entry.isCorrect ? "correct" : "incorrect"}`;

      const title = document.createElement("h3");
      title.textContent = `Question ${answerIndex + 1}`;

      const questionText = document.createElement("p");
      questionText.textContent = entry.question;

      const yourAnswer = document.createElement("p");
      yourAnswer.innerHTML = `<strong>Your answer:</strong> ${entry.selected}`;

      const correctAnswer = document.createElement("p");
      correctAnswer.innerHTML = `<strong>Correct answer:</strong> ${entry.correct}`;

      const explanation = document.createElement("p");
      explanation.className = "remembrall-review-explanation";
      explanation.textContent = entry.explanation;

      item.append(title, questionText, yourAnswer, correctAnswer, explanation);
      reviewSection.appendChild(item);
    });

    const summary = document.createElement("p");
    summary.style.textAlign = "center";
    summary.style.marginTop = "0.5rem";
    summary.textContent =
      score === questions.length
        ? "Well done — you recalled the key ideas from this segment."
        : "Review this section before continuing the lecture.";
    reviewSection.appendChild(summary);

    nextBtn.style.display = "inline-block";
    nextBtn.textContent = "Resume Lecture →";
  };

  const resumeLecture = (event) => {
    event.stopPropagation();
    dismissQuizOverlay(overlay);
  };

  nextBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (showingSkipConfirm || !quizStarted) return;

    if (showingReview) {
      resumeLecture(event);
      return;
    }

    if (index === questions.length - 1 && answered) {
      renderReviewAnswers();
      return;
    }

    if (index >= questions.length - 1) {
      return;
    }

    index += 1;
    renderQuestion();
  });

  renderPauseIntro();
}
