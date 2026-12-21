// Why a command given to the simulation was refused, in the user's language
import { t } from "@/utils/i18n";

export function explain(error: string): string {
  const messages: Record<string, string> = {
    "Invalid target state": t("Invalid target state"),
    "No active wars": t("No active wars"),
    "No alliances can be dissolved": t("No alliances can be dissolved"),
    "No house can lead a civil war": t("No house can lead a civil war"),
    "That state is not a vassal of this realm": t("That state is not a vassal of this realm"),
    "The alliance is refused": t("The alliance is refused"),
    "The civil war did not break out": t("The civil war did not break out"),
    "The rebellion did not break out": t("The rebellion did not break out"),
    "The target is already a vassal": t("The target is already a vassal"),
    "The two states are already at war": t("The two states are already at war"),
    "The two states are at war": t("The two states are at war"),
    "The two states are not at war": t("The two states are not at war"),
    "This person cannot be appointed": t("This person cannot be appointed"),
    "This person cannot be heir": t("This person cannot be heir"),
    "This person is already dead": t("This person is already dead"),
    "This person is already the leader": t("This person is already the leader"),
    "This state is not simulated": t("This state is not simulated"),
    "This state is no vassal": t("This state is no vassal")
  };
  return messages[error] ?? error;
}
