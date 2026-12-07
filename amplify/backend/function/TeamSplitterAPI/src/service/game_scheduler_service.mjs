import {getSchedulesByDateRangeAndStatus, updateGameScheduleStatusAndPollId, claimGameScheduleScoreQuestion, clearGameScheduleScoreAskedAt} from "../repo/game_schedule_repo.mjs";
import { sendMessage, sendPoll } from "./telegram_api.mjs";
import { getPoll, savePoll } from "../repo/poll_repo.mjs";


const chatId = process.env.CHAT_ID;

const HOUR = 60 * 60 * 1000;
const SCORE_QUESTION_DELAY = 2 * HOUR; //after the game start time
const SCORE_QUESTION_WINDOW = 24 * HOUR; //don't ask about older games

export const handleGameSchedule = async () => {
    // run both jobs even if one fails, then report the first failure
    const results = [];
    let firstError;
    for (const job of [openNextPoll, askForScores]) {
        try {
            results.push(await job());
        } catch (e) {
            console.log(`${job.name} failed: ${e?.stack ?? e}`);
            firstError ??= e;
        }
    }
    if (firstError) {
        throw firstError;
    }
    return results.join('; ');
}

const openNextPoll = async () => {
    const fromDate = Date.now();
    const toDate = fromDate + (2 * 24 * 60 * 60 * 1000); //2 days in advance
    console.log(`handleGameSchedule invoked. Looking for CREATED schedules from=${fromDate} to=${toDate}`);
    let schedules = (await getSchedulesByDateRangeAndStatus(fromDate, toDate, 'CREATED')).Items;
    console.log(`Found ${schedules?.length ?? 0} CREATED schedule(s) in range`);

    schedules = schedules.sort((a,b)=> a.date - b.date);

    if (schedules.length > 0) {
      const schedule = schedules.shift();
      console.log(`Selected schedule id=${schedule.id}, date=${schedule.date}, location=${schedule.location}`);
      const pollTitle = createPollTitle(schedule);
      console.log(`Created poll title="${pollTitle}"`);

      const payload = {
        "chat_id": chatId,
        "question": pollTitle,
        "options": ["+", "-"],
        "is_anonymous": false
      }

      const sendPollResponse =  await sendPoll(payload);
      console.log(`sendPollResponse=${JSON.stringify(sendPollResponse)}`);
      
      const result = sendPollResponse.result;
      const poll = result.poll;
    
        const pollDocument = {
            id: poll.id,
            question: poll.question,
            createdAt: Date.now(),
            messageId: result.message_id,
            chatId: result.chat.id,
            answers: []
        };

      console.log(`Saving poll document id=${pollDocument.id}, messageId=${pollDocument.messageId}, chatId=${pollDocument.chatId}`);
      await savePoll(pollDocument);

      console.log(`Updating schedule id=${schedule.id} to POLL_OPENED with pollId=${pollDocument.id}`);
      await updateGameScheduleStatusAndPollId(schedule.id, pollDocument.id, 'POLL_OPENED');
      console.log(`Poll created id=${poll.id} for schedule id=${schedule.id}`);
      return `Poll created id=${poll.id}`;
    } else {
      console.log('No game schedules to open a poll for');
      return 'no game schedules';
    }
}

// Posts "What was the score today?" in reply to the poll of each game that started 2+ hours ago
const askForScores = async () => {
    const now = Date.now();
    const schedules = (await getSchedulesByDateRangeAndStatus(now - SCORE_QUESTION_WINDOW, now - SCORE_QUESTION_DELAY, 'POLL_OPENED')).Items
        .filter((schedule) => !schedule.scoreAskedAt);
    console.log(`Found ${schedules.length} game(s) to ask the score for`);

    let asked = 0;
    for (const schedule of schedules) {
        try {
            await claimGameScheduleScoreQuestion(schedule.id, now);
        } catch (e) {
            console.log(`Skipping schedule id=${schedule.id}, already asked or not claimable: ${e?.name ?? e}`);
            continue;
        }
        try {
            const poll = schedule.pollId ? (await getPoll(schedule.pollId)).Item : undefined;
            const response = await sendMessage({
                chat_id: poll?.chatId ?? chatId,
                text: "⚽️ What was the score today? Reply with it, e.g. Blue 9:3 Red",
                ...(poll?.messageId ? { reply_to_message_id: poll.messageId, allow_sending_without_reply: true } : {}),
            });
            if (!response?.ok) {
                throw new Error(`sendMessage not ok: ${JSON.stringify(response)}`);
            }
            asked++;
            console.log(`Asked the score for schedule id=${schedule.id}`);
        } catch (e) {
            console.log(`Asking the score failed for schedule id=${schedule.id}, will retry next run: ${e?.stack ?? e}`);
            await clearGameScheduleScoreAskedAt(schedule.id);
        }
    }
    return `asked the score for ${asked} game(s)`;
}

const parkNames = {
    "Patch Reef": "Patch Reef Park",
};

// e.g. "🕕 Mon, Dec 14, 8:00pm 🕕\n📍Patch Reef Park📍\n⚽️ South West Field ⚽️"
export const createPollTitle = (schedule) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
        timeZone: "America/New_York",
        weekday: "short",
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
        hour12: true,
    }).formatToParts(new Date(schedule.date)).map(({ type, value }) => [type, value]));
    const time = `${parts.hour}:${parts.minute}${parts.dayPeriod.toLowerCase()}`;
    const lines = [
        `🕕 ${parts.weekday}, ${parts.month} ${parts.day}, ${time} 🕕`,
        `📍${parkNames[schedule.location] ?? schedule.location}📍`,
    ];
    if (schedule.field) {
        lines.push(`⚽️ ${schedule.field} Field ⚽️`);
    }
    return lines.join("\n");
}
