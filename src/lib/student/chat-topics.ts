import type { ChatTopicSet } from '../instructor/chat-topics'

// Suggestions are prompts, not canned answers. They go through the same
// authenticated OpenRouter request and read-only tools as a typed question.
export const studentChatTopics: ChatTopicSet = {
  topics: {
    nextClass: {
      label: 'When is my next class?',
      prompt: 'When is my next booked class? Include the time, centre and instructor.',
      followUps: ['week', 'credits', 'book'],
    },
    week: {
      label: 'What classes have I booked this week?',
      prompt: 'List the classes I have booked or am waitlisted for this week (Monday to Sunday).',
      followUps: ['nextClass', 'attendance', 'book'],
    },
    credits: {
      label: 'How many class credits do I have?',
      prompt: 'How many class credits do I have, is my membership active, and are any credits expiring soon?',
      followUps: ['book', 'nextClass', 'grading'],
    },
    grading: {
      label: 'Am I ready for my next grading?',
      prompt: 'Am I ready for my next grading? Check every requirement for my next grade and tell me what is still missing.',
      followUps: ['gradingDates', 'attendance', 'credits'],
    },
    gradingDates: {
      label: 'When are the upcoming gradings?',
      prompt: 'Which upcoming gradings can I apply for, what are the application deadlines, and have I already applied?',
      followUps: ['grading', 'nextClass', 'credits'],
    },
    attendance: {
      label: 'How is my attendance?',
      prompt: 'Summarise my attendance: how many classes I attended, was late for or missed, and my attendance rate.',
      followUps: ['grading', 'week', 'nextClass'],
    },
    book: {
      label: 'How do I book a class?',
      prompt: 'How do I book a class in the app? Also tell me which classes this week still have spots left.',
      followUps: ['credits', 'week', 'nextClass'],
    },
  },
  starters: ['nextClass', 'credits', 'grading', 'attendance'],
  defaultFollowUps: ['nextClass', 'credits', 'grading'],
}
