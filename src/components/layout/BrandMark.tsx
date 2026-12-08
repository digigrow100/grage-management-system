import Image from "next/image";

export function BrandMark({ size = 36 }: { size?: 36 | 48 }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-lg bg-white ${size === 48 ? "h-12 w-12" : "h-9 w-9"}`}
    >
      <Image
        src="/garage-birmingham-logo.png"
        alt="Garage Birmingham logo"
        width={size}
        height={size}
        className="h-full w-full object-contain p-1"
        priority
      />
    </span>
  );
}
