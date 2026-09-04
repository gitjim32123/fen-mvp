import NativeStreetBrowseMap from "./NativeStreetBrowseMap";
import type { BrowseMapProps } from "./BrowseMapBase";

export default function NativeBrowseMap(props: BrowseMapProps) {
  return <NativeStreetBrowseMap {...props} jobs={props.jobs.filter(Boolean)} />;
}
