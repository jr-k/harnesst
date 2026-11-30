import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

// Custom --shadow-* theme values; without them `shadow-none` cannot override
// `shadow-raised` and both end up in the class list.
const twMerge = extendTailwindMerge({
  extend: {
    theme: {
      shadow: ["raised", "composer", "submit"],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
