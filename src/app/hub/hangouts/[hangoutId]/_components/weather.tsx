import { TriangleAlert } from "lucide-react";
import type { StopWeather } from "@/lib/weather";
import { describeWeather } from "@/lib/weather-codes";

const NO_FORECAST = {
  none: "No forecast (stop not on the map)",
  far: "Forecast not available yet",
  unavailable: "Forecast unavailable",
};

export function WeatherChip({ weather }: { weather: StopWeather }) {
  if (weather.status !== "ok") {
    return <p className="text-muted-foreground text-xs">{NO_FORECAST[weather.status]}</p>;
  }
  const { label, Icon } = describeWeather(weather.code);
  // the line already gives the sky and the chance of precipitation; warn only about the rest
  const extra = weather.warnings.filter(
    (warning) => warning !== label && !warning.endsWith("% precipitation")
  );
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-xs">
      <Icon className="size-4" aria-hidden="true" />
      <span
        className={
          weather.warnings.length > 0
            ? "text-destructive inline-flex items-center gap-1 font-medium"
            : undefined
        }
      >
        {/* colour alone would not say it is a warning; the extra ones bring their own icon */}
        {weather.warnings.length > 0 && extra.length === 0 ? (
          <>
            <TriangleAlert className="size-3.5" aria-hidden="true" />
            <span className="sr-only">Warning:</span>
          </>
        ) : null}
        {label}, {weather.temperature}°C · {weather.chance}% precipitation
      </span>
      {extra.length > 0 ? (
        <span className="text-destructive inline-flex items-center gap-1 font-medium">
          <TriangleAlert className="size-3.5" aria-hidden="true" />
          {extra.join(", ")}
        </span>
      ) : null}
    </p>
  );
}
