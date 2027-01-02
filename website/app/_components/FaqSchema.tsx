import faqs from "@/lib/faq-schema.json";
import JsonLd from "./JsonLd";

// Only questions and answers that are visible on the same page.
export default function FaqSchema({ path }: { path: string }) {
  const data = (faqs as Record<string, object>)[path];
  return data ? <JsonLd data={data} /> : null;
}
