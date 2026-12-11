import FloatingChatbot from '@/components/FloatingChatbot'
import type { ChatAssistantConfig } from '@/components/FloatingChatbot'
import { supabase } from '@/lib/supabase'
import { createStudentChatClient } from '@/lib/student/chat'
import type { StudentBookingAction } from '@/lib/student/chat'
import ChatBookingCard from '@/components/student/ChatBookingCard'
import { studentChatTopics } from '@/lib/student/chat-topics'

const studentAssistant: ChatAssistantConfig = {
  requestReply: createStudentChatClient(supabase),
  topicSet: studentChatTopics,
  greeting: 'Hi, I’m DojoGPT. Pick a question below, ask about your classes, credits or grading, or tell me which class you want to book.',
  renderActions: actions => (actions as StudentBookingAction[]).map(action => (
    <ChatBookingCard key={action.eventId} action={action} />
  )),
}

/** The OpenRouter-backed DojoGPT panel for signed-in students. */
export default function StudentChatbot({ userId }: { userId: string }) {
  return <FloatingChatbot userId={userId} assistant={studentAssistant} />
}
