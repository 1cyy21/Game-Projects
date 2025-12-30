console.log("RUNNING index.js from:", __filename);
const express = require("express");
const cors = require("cors");
const { createServer } = require("http");
const { Server } = require("socket.io");

const app = express();
app.use(cors());

const httpServer = createServer(app);

const io = new Server(httpServer, {
    cors: { origin: "*" },
});

// In-memory room store (MVP)
const rooms = new Map();
// roomCode -> { hostId, players: Map<socketId, name>, phase, phaseEndsAt }

function getOrCreateRoom(roomCode) {
    if (!rooms.has(roomCode)) {
        rooms.set(roomCode, {
            hostId: null,
            players: new Map(),
            phase: "LOBBY",
            phaseEndsAt: null,
            timer: null,

            round: 1,
            clues: new Map(), // stores players clues each round 
        });
    }
    return rooms.get(roomCode);
}

// send current room state to everyone
function broadcastRoom(roomCode) {
    // store room info in variable
    const room = rooms.get(roomCode);

    // if room doesn't exist, return
    if (!room) return;

    // make a simple array of player info
    const players = Array.from(room.players.entries()).map(([id, name]) => ({
        id,
        name,
        isHost: id === room.hostId,
    }));
    // outputs something like [id: "abc123", name: "kieran", ishost: true/false]

    const cluesObj = {};
    for (const [pid, roundsMap] of room.clues.entries()){
        cluesObj[pid] = {};
        for (const [r, clue] of roundsMap.entries()){
            cluesObj[pid][r] = clue;
        }
    }
    // outputs something like [pid: "abc123", round: "1"] = "clue"

    // sends room status info to client
    io.to(roomCode).emit("room:update", {
        roomCode,
        players,
        phase: room.phase,
        phaseEndsAt: room.phaseEndsAt,
        round: room.round,
        clues: cluesObj,
    });
}

function setPhase(roomCode, nextPhase, durationMs = null) {
    const room = rooms.get(roomCode);
    if (!room) return;

    room.phase = nextPhase;
    room.phaseEndsAt = durationMs ? Date.now() + durationMs : null;

    if (room.timer) clearTimeout(room.timer);
    room.timer = null;

    // Auto-advance after a timer if needed
    if (durationMs) {
        room.timer = setTimeout(() => {
            // simple demo cycle
            if (room.phase === "CLUE_SUBMIT") {
                setPhase(roomCode, "CLUE_REVEAL", 10_000);
            } else if (room.phase == "CLUE_REVEAL"){
                setPhase(roomCode, "DISCUSSION", 30_000); // 30s demo discussion
            } else if (room.phase === "DISCUSSION") {
                room.round += 1
                broadcastRoom(roomCode);
                setPhase(roomCode, "CLUE_SUBMIT", 90_000);
            }
        }, durationMs);
    }

    broadcastRoom(roomCode);
}

function normalizeClue(text) {
    return String(text || "").trim().replace(/\s+/g, " ");
}

function isValidClue(text) {
    const t = normalizeClue(text);
    if (!t) return false;
    if (t.length > 24) return false;
    const words = t.split(" ").filter(Boolean);
    return words.length >= 1 && words.length <= 3;
}

io.on("connection", (socket) => {
    console.log("connected:", socket.id);

    socket.on("room:join", ({ roomCode, name }) => {
        if (!roomCode || !name) return;

        const code = String(roomCode).toUpperCase();
        const room = getOrCreateRoom(code);

        socket.join(code);
        room.players.set(socket.id, String(name).slice(0, 18));

        if (!room.hostId) room.hostId = socket.id;

        broadcastRoom(code);
    });

    socket.on("game:start", ({ roomCode }) => {
        const code = String(roomCode).toUpperCase();
        const room = rooms.get(code);
        if (!room) return;

        // Only host can start
        if (socket.id !== room.hostId) return;

        // Start at CLUE_SUBMIT (demo timer: 15s)
        setPhase(code, "CLUE_SUBMIT", 90_000);
    });

    socket.on("clue:submit", ({ roomCode, text }) => {
        const code = String(roomCode).toUpperCase();
        const room = rooms.get(code);
        if(!room) return;

        // only allow clues during clue_submit phase
        if (room.phase !== "CLUE_SUBMIT") return;

        const clue = normalizeClue(text);
        if(!isValidClue(clue)){
            socket.emit("clue:error", {message: "Clue must be 1-3 words & <= 24 characters.",});
            return;
        }

        // ensure player has round->clue map
        if (!room.clues.has(socket.id)) room.clues.set(socket.id, new Map());
        const playerRounds = room.clues.get(socket.id);

        // prevent resubmission
        if (playerRounds.has(room.round)){
            socket.emit("clue:error", {message: "You have already submitted your answer.",});
            return;
        }
        
        // store this round's clue
        playerRounds.set(room.round, clue);

        // end if everyone submitted
        const playerIDs = Array.from(room.players.keys());
        const allSubmitted = playerIDs.every((pid) => {
            const m = room.clues.get(pid);
            return m && m.has(room.round);
        })

        if (allSubmitted){
            setPhase(code, "CLUE_REVEAL", 3000);
        }

        broadcastRoom(code);
    });

    socket.on("disconnect", () => {
        // Remove player from any rooms they were in
        for (const [code, room] of rooms.entries()) {
            if (room.players.has(socket.id)) {
                room.players.delete(socket.id);

                // Host migration
                if (room.hostId === socket.id) {
                    const next = room.players.keys().next().value || null;
                    room.hostId = next;
                }

                // If room empty, delete it
                if (room.players.size === 0) {
                    if (room.timer) clearTimeout(room.timer);
                    rooms.delete(code);
                } else {
                    broadcastRoom(code);
                }
            }
        }
    });
});

app.get("/", (req, res) => res.send("Server is running."));

httpServer.listen(3001, () => {
    console.log("Socket server listening on http://localhost:3001");
});
