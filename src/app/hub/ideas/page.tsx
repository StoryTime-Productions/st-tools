import { redirect } from "next/navigation";

/** The Ideas tab is gone: new ideas from `/idea` are To do items on the bucket list. Old links land there. */
export default function HubIdeasPage() {
  redirect("/bucket-list");
}
