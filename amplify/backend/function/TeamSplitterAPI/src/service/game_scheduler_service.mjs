import {getSchedulesByDateRangeAndStatus, updateGameScheduleStatusAndPollId} from "../repo/game_schedule_repo.mjs";
import { sendPoll } from "./telegram_api.mjs";
import { savePoll } from "../repo/poll_repo.mjs";


const chatId = process.env.CHAT_ID;

export const handleGameSchedule = async () => {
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
