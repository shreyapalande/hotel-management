import { Link } from "react-router";

import type { Guest } from "../../api/types";
import { formatTimestamp } from "../../components/formatTimestamp";
import { listLinkClass } from "../../components/linkStyles";
import { SortableHeader } from "../../components/SortableHeader";
import { TableScroll } from "../../components/TableScroll";
import { usePropertyAccess } from "../properties/propertyContext";
import type { GuestListParams } from "./schemas";

type Sort = GuestListParams["sort"];

type GuestsTableProps = {
  guests: Guest[];
  sort: Sort;
  onSort: (sort: Sort) => void;
  /** True while the next page or search loads: the old rows stay, dimmed. */
  stale: boolean;
};

export function GuestsTable({ guests, sort, onSort, stale }: GuestsTableProps) {
  const { propertyId } = usePropertyAccess();

  return (
    <TableScroll>
      <table aria-busy={stale} className={`w-full text-left text-sm ${stale ? "opacity-60" : ""}`}>
        <thead className="border-b border-forest text-muted">
          <tr>
            <SortableHeader label="Name" column="name" sort={sort} onSort={onSort} />
            <th className="py-2 font-medium">Phone</th>
            <th className="py-2 font-medium">Email</th>
            <th className="py-2 font-medium max-sm:hidden">Nationality</th>
            <SortableHeader
              label="Added"
              column="created_at"
              sort={sort}
              onSort={onSort}
              hideOnPhones
            />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {guests.map((guest) => (
            <tr key={guest.id}>
              <td className="py-2">
                <Link to={`/p/${propertyId}/guests/${guest.id}`} className={listLinkClass}>
                  {guest.full_name}
                </Link>
              </td>
              <td className="py-2 whitespace-nowrap">{guest.phone ?? "—"}</td>
              <td className="py-2">{guest.email ?? "—"}</td>
              <td className="py-2 max-sm:hidden">{guest.nationality ?? "—"}</td>
              <td className="py-2 whitespace-nowrap max-sm:hidden">
                {formatTimestamp(guest.created_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </TableScroll>
  );
}
