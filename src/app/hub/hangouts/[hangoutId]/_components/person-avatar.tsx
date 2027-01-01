import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

/** A StoryTime member's picture, or their initial. The name beside it carries the meaning. */
export function PersonAvatar({ name, url }: { name: string; url?: string | null }) {
  return (
    <Avatar className="size-6" aria-hidden="true">
      <AvatarImage src={url ?? undefined} alt="" />
      <AvatarFallback className="text-xs font-semibold">
        {name.charAt(0).toUpperCase()}
      </AvatarFallback>
    </Avatar>
  );
}
