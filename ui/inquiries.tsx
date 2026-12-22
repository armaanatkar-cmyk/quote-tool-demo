import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import EmailApplication01, {
  type Email,
  type InquiryUpdate,
} from "../components/ui/shadcn-studio-email-application-01";

type InquiryResponse = {
  inquiries?: Array<Omit<Email, "date" | "thread"> & { date: string; thread: { messages: Array<Omit<Email["thread"]["messages"][number], "date"> & { date: string }> } }>;
  warning?: string;
  error?: string;
};

const toEmail = (row: NonNullable<InquiryResponse["inquiries"]>[number]): Email => ({
  ...row,
  date: new Date(row.date),
  thread: { messages: row.thread.messages.map((message) => ({ ...message, date: new Date(message.date) })) },
});

// The page with nothing to list still needs a way back.
function Notice({ text }: { text: string }) {
  return (
    <div className="grid h-full place-content-center justify-items-center gap-3 px-6 text-center text-sm text-[#143957]">
      <p>{text}</p>
      <a href="/" className="rounded-md px-3 py-1.5 font-medium underline underline-offset-4">Menu</a>
    </div>
  );
}

function InquiriesPage() {
  const [emails, setEmails] = useState<Email[] | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const response = await fetch("/api/inquiries");
        const body = (await response.json()) as InquiryResponse;
        if (!response.ok) throw new Error(body.error || "Could not load inquiries.");
        if (stop) return;
        setEmails((body.inquiries ?? []).map(toEmail));
        setWarning(body.warning ?? null);
      } catch (error) {
        if (!stop) setWarning(error instanceof Error ? error.message : "Could not load inquiries.");
      }
    };
    load();
    const timer = setInterval(load, 10 * 60 * 1000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  const save = ({ id, ...patch }: InquiryUpdate) => {
    fetch(`/api/inquiries/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    })
      .then((response) => {
        if (!response.ok) throw new Error();
      })
      .catch(() => setWarning("That change could not be saved. Reload and try again."));
  };

  if (!emails) return <Notice text={warning ?? "Loading inquiries…"} />;
  if (!emails.length && warning) return <Notice text={warning} />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      {warning && (
        <p role="status" className="border-b border-[#e4d8c4] bg-[#fdf3e1] px-4 py-2 text-center text-sm text-[#8f4700]">
          {warning}
        </p>
      )}
      <EmailApplication01 mailData={emails} onInquiryChange={save} />
    </div>
  );
}

const root = document.getElementById("inquiries-root");
if (root) createRoot(root).render(<InquiriesPage />);
