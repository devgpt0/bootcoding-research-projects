
import { GoogleGenAI } from "@google/genai";
import { WebSocketServer, WebSocket } from "ws";
import dotenv from "dotenv";
import path from "path";

// Read the existing .env file from the parent project.
dotenv.config({
  path: path.resolve(process.cwd(), "../.env"),
});

const API_KEY = process.env.GEMINI_API_KEY;
const MODEL = process.env.GEMINI_LIVE_MODEL || "gemini-3.8-live";
const PORT = 3002;

if (!API_KEY) {
  throw new Error("GEMINI_API_KEY is missing from the parent .env file");
}

const ai = new GoogleGenAI({
  apiKey: API_KEY,
  httpOptions: {
    apiVersion: "v1beta",
  },
});

const wss = new WebSocketServer({ port: PORT });

console.log(`Gemini Live WebSocket server starting on port ${PORT}`);

wss.on("connection", async (client) => {
  console.log("Frontend connected.");

  let session;

  try {
    session = await ai.live.connect({
      model: MODEL,

      config: {
        responseModalities: ["AUDIO"],

        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: "Kore",
            },
          },
        },

        systemInstruction: {
          parts: [
            {
              text:
                "You are Maaya, a friendly female interview assistant. " +
                "Speak the text supplied to you naturally and clearly. " +
                "Do not add questions, explanations, greetings, or extra information. " +
                "Only speak the supplied text.",
            },
          ],
        },
      },

      callbacks: {
        onopen: () => {
          console.log("Gemini Live connected.");
        },

        onmessage: (message) => {
          // Handle Gemini interruption.
          if (message.serverContent?.interrupted) {
            if (client.readyState === WebSocket.OPEN) {
              client.send(
                JSON.stringify({
                  type: "interrupted",
                })
              );
            }

            return;
          }

          // Extract audio response parts.
          const parts =
            message.serverContent?.modelTurn?.parts || [];

          for (const part of parts) {
            if (part.inlineData?.data) {
              if (client.readyState === WebSocket.OPEN) {
                client.send(
                  JSON.stringify({
                    type: "audio",
                    data: part.inlineData.data,
                    mimeType: part.inlineData.mimeType,
                  })
                );
              }
            }
          }

          // Notify frontend when Maaya finishes speaking.
          if (message.serverContent?.turnComplete) {
            if (client.readyState === WebSocket.OPEN) {
              client.send(
                JSON.stringify({
                  type: "turn_complete",
                })
              );
            }
          }
        },

        onerror: (error) => {
          console.error("Gemini Live error:", error.message);
        },

        onclose: () => {
          console.log("Gemini Live session closed.");
        },
      },
    });

    // Notify frontend that the Gemini session is ready.
    if (client.readyState === WebSocket.OPEN) {
      client.send(
        JSON.stringify({
          type: "connected",
        })
      );
    }

    // Receive text messages from the frontend.
    client.on("message", (rawMessage) => {
      try {
        const message = JSON.parse(rawMessage.toString());

        if (message.type === "text") {
          if (
            typeof message.text !== "string" ||
            !message.text.trim()
          ) {
            return;
          }

          session.sendClientContent({
            turns: [
              {
                role: "user",
                parts: [{ text: message.text.trim() }],
              },
            ],
            turnComplete: true,
          });
        }
      } catch (error) {
        console.error("Invalid frontend message:", error);
      }
    });

    // Close Gemini session when frontend disconnects.
    client.on("close", () => {
      console.log("Frontend disconnected.");
      session?.close();
    });

  } catch (error) {
    console.error("Failed to start Gemini Live session:", error);

    if (client.readyState === WebSocket.OPEN) {
      client.send(
        JSON.stringify({
          type: "error",
          message: "Could not connect to Gemini Live.",
        })
      );

      client.close();
    }
  }
});

wss.on("error", (error) => {
  console.error("WebSocket server error:", error);
});
