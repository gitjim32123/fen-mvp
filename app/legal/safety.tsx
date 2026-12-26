import { LegalScreen } from "../../components/legal/LegalScreen";
import { legalPages } from "../../components/legal/legalContent";

export default function SafetyScreen() {
  return <LegalScreen page={{
      ...legalPages.safety,
      links: [
        { label: "Police: how to report crime", href: "https://www.police.uk/pu/contact-us/what-and-how-to-report/how-to-report" },
        { label: "Report Fraud", href: "https://www.reportfraud.police.uk/" },
        { label: "Internet Watch Foundation: report child sexual abuse imagery", href: "https://www.iwf.org.uk/uk-report/" },
      ],
    }} />;
}
