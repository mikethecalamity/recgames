/** What an email or text provider said. No `error`: it took the message. */
export interface SendResult {
  error?: string;
  /** No clear answer (timeout, network, 5xx): it may have gone, so it isn't sent again */
  unknown?: boolean;
  /** Refused for sending too fast (429): try later, and don't count it as a try */
  busy?: boolean;
}

export const MAYBE_SENT = "May not have arrived";
