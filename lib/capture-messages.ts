// Student-facing messages for capture failures.
export function captureFailureMessage(code: string | null): string {
  switch (code) {
    case "restricted":
      return "This link is restricted. Open the chat, click Share, choose the public link option, and paste the new link. If your school or team account can't make public links, use copy-paste instead.";
    case "signin":
      return "That link asks for a sign-in, so we can't read it. Please use copy-paste instead.";
    case "slow":
      return "Reading your link is taking longer than expected. You can keep waiting, or use copy-paste instead.";
    case "superseded":
      return "A newer link replaced this one.";
    default:
      return "We couldn't read the conversation from that link. Please use copy-paste instead.";
  }
}
