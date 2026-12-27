import type { WhoCame } from "@/lib/who-came";

function Names({ title, people }: { title: string; people: WhoCame["members"] }) {
  if (people.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-muted-foreground font-semibold">
        {title} · {people.length}
      </h3>
      <ul aria-label={title} className="m-0 flex list-none flex-wrap gap-2 p-0">
        {people.map((person) => (
          <li key={person.id} className="rounded-full border px-3 py-1 font-medium break-all">
            {person.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Who was there, as plain lists of names: the group's members, then the people they brought. */
export function WhoCameList({ data }: { data: WhoCame }) {
  return (
    <div className="space-y-4 text-sm">
      <Names title="Core members" people={data.members} />
      <Names title="Guests" people={data.guests} />
    </div>
  );
}
