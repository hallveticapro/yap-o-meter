import { ArrowLeft } from "lucide-react";
import Brand from "@/components/brand";

export default function NotFound() {
  return (
    <main className="missing">
      <Brand />
      <h1>Page not found</h1>
      <p>Check the address or go back to the classroom meter.</p>
      <a className="action primary" href="/"><ArrowLeft /> Back to the meter</a>
    </main>
  );
}
