import { LegalScreen } from "../../components/legal/LegalScreen";
import { legalPages } from "../../components/legal/legalContent";

export default function PaymentsScreen() {
  return <LegalScreen page={{
    ...legalPages.payments,
    links: [
      { label: "GOV.UK: report changes to Universal Credit", href: "https://www.gov.uk/universal-credit/changes-of-circumstances" },
      { label: "Citizens Advice: benefits", href: "https://www.citizensadvice.org.uk/benefits/" },
    ],
  }} />;
}
