import { SpecialPage } from "../special-products/special-page";

export const dynamic = "force-dynamic";

export default function Page() {
  return <SpecialPage kind="box" section="sealed" />;
}
