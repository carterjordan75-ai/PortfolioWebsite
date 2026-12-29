import { redirect } from 'next/navigation'

// The minimal study is now the real home page.
export default function HomeMinimal() {
  redirect('/')
}
