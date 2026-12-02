
"use client";

import { useState } from "react";

const questions = [
  {
    title: "Let's get to know you",
    question: "Hello! Could you please tell me your full name?",
    type: "voice",
  },
  {
    title: "Your experience",
    question: "Could you tell me about your previous work experience?",
    type: "voice",
  },
  {
    title: "Location preference",
    question:
      "The job location is Pune. Are you comfortable working at this location?",
    type: "choice",
  },
  {
    title: "Interview question 1",
    question:
      "Suppose you have multiple orders to pack within a short time. How would you make sure all orders are packed correctly and delivered on time?",
    type: "voice",
  },
  {
    title: "Interview question 2",
    question:
      "If you notice that a product is damaged while picking an order, what would you do?",
    type: "voice",
  },
  {
    title: "Interview complete",
    question: "Thank you for your time. Your interview is now complete.",
    type: "end",
  },
];

export default function VoiceAgentPage() {
  const [currentStep, setCurrentStep] = useState(0);
  const [locationAnswer, setLocationAnswer] = useState("");

  const currentQuestion = questions[currentStep];
  const isComplete = currentStep === questions.length - 1;

  function handleNext() {
    if (currentStep === 2 && !locationAnswer) return;

    if (currentStep < questions.length - 1) {
      setCurrentStep((step) => step + 1);
    }
  }

  return (
    <main className="min-h-screen bg-[#f7f8f7] px-5 py-10 text-[#18352c]">
      <div className="mx-auto max-w-3xl">
        <header className="mb-10 flex items-center justify-between">
          <a href="/" className="text-2xl font-bold tracking-tight">
            havet <span className="text-[#1a9f76]">AI</span>
          </a>
          <span className="rounded-full bg-white px-4 py-2 text-sm shadow-sm">
            Warehouse Associate · Pune
          </span>
        </header>

        <section className="rounded-3xl border border-gray-100 bg-white p-8 shadow-sm sm:p-12">
          <div className="mb-8">
            <div className="mb-3 flex justify-between text-sm text-gray-500">
              <span>Interview progress</span>
              <span>{Math.min(currentStep + 1, 5)} of 5</span>
            </div>

            <div className="h-2 overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-[#1a9f76] transition-all"
                style={{
                  width: `${(Math.min(currentStep + 1, 5) / 5) * 100}%`,
                }}
              />
            </div>
          </div>

          <p className="mb-3 text-sm font-semibold uppercase tracking-wider text-[#1a9f76]">
            {currentQuestion.title}
          </p>

          <h1 className="mb-10 text-2xl font-semibold leading-relaxed sm:text-3xl">
            {currentQuestion.question}
          </h1>

          {currentQuestion.type === "voice" && (
            <div className="flex flex-col items-center py-6">
              <button
                type="button"
                disabled
                className="flex h-20 w-20 items-center justify-center rounded-full bg-[#1a9f76] text-3xl text-white opacity-80"
                aria-label="Microphone connection coming soon"
              >
                🎙️
              </button>
              <p className="mt-4 text-sm text-gray-500">
                Voice connection will be enabled shortly
              </p>
            </div>
          )}

          {currentQuestion.type === "choice" && (
            <div className="mb-8 grid grid-cols-2 gap-4">
              {["Yes", "No"].map((answer) => (
                <button
                  key={answer}
                  type="button"
                  onClick={() => setLocationAnswer(answer)}
                  className={`rounded-xl border p-5 font-semibold transition ${
                    locationAnswer === answer
                      ? "border-[#1a9f76] bg-[#eaf7f1] text-[#147653]"
                      : "border-gray-200 hover:border-[#1a9f76]"
                  }`}
                >
                  {answer}
                </button>
              ))}
            </div>
          )}

          {currentQuestion.type !== "end" && (
            <div className="mt-8 flex justify-end">
              <button
                type="button"
                onClick={handleNext}
                disabled={currentQuestion.type === "choice" && !locationAnswer}
                className="rounded-xl bg-[#174d3b] px-8 py-3 font-semibold text-white transition hover:bg-[#103b2d] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Continue
              </button>
            </div>
          )}

          {isComplete && (
            <p className="text-center font-medium text-[#1a9f76]">
              You have completed all interview steps.
            </p>
          )}
        </section>

        <p className="mt-6 text-center text-sm text-gray-400">
          Powered by Havet AI · Voice-based candidate screening
        </p>
      </div>
    </main>
  );
}
