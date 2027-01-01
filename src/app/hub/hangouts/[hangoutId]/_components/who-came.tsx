import { PersonAvatar } from "@/app/hub/hangouts/[hangoutId]/_components/person-avatar";
import type { WhoCame } from "@/lib/who-came";

interface Person {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

function Names({
  title,
  people,
  pictured,
}: {
  title: string;
  people: Person[];
  pictured?: boolean;
}) {
  if (people.length === 0) return null;
  return (
    <section className="space-y-2">
      <h3 className="text-muted-foreground font-semibold">
        {title} · {people.length}
      </h3>
      <ul aria-label={title} className="m-0 flex list-none flex-wrap gap-2 p-0">
        {people.map((person) => (
          <li
            key={person.id}
            className={`flex items-center gap-2 rounded-full border py-1 pr-3 font-medium break-all ${
              pictured ? "pl-1" : "pl-3"
            }`}
          >
            {pictured ? <PersonAvatar name={person.name} url={person.avatarUrl} /> : null}
            {person.name}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Who was there: StoryTime members with their pictures, then everyone else. */
export function WhoCameList({ data }: { data: WhoCame }) {
  return (
    <div className="space-y-4 text-sm">
      <Names title="ST" people={data.members} pictured />
      <Names title="Others" people={data.guests} />
    </div>
  );
}
