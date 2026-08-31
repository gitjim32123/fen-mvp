import BrowseMapBase, { type BrowseMapProps } from "./BrowseMapBase";

export default function NativeBrowseMap(props: BrowseMapProps) {
  return <BrowseMapBase {...props} jobs={props.jobs.filter(Boolean)} />;
}
