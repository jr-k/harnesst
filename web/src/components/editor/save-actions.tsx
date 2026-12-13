import { useTranslations } from "next-intl";
import {
	HeaderButton,
	HeaderPrimaryButton,
} from "@/components/layout/subpage-header";

interface SaveActionsProps {
	isDirty: boolean;
	isSaving: boolean;
	/** Extra validity gate on top of dirtiness (required fields, valid schedule…). */
	canSave?: boolean;
	onSave: () => void;
	onCancel?: () => void;
	saveLabel?: string;
}

/** Explicit-save button pair: optional Cancel + primary brand Save. */
export function SaveActions({
	isDirty,
	isSaving,
	canSave = true,
	onSave,
	onCancel,
	saveLabel,
}: SaveActionsProps) {
	const tc = useTranslations("common");
	return (
		<>
			{onCancel && (
				<HeaderButton
					onClick={() => {
						onCancel();
					}}
					disabled={isSaving}
				>
					{tc("cancel")}
				</HeaderButton>
			)}
			<HeaderPrimaryButton
				onClick={() => {
					onSave();
				}}
				disabled={!isDirty || !canSave || isSaving}
			>
				{isSaving ? tc("saving") : (saveLabel ?? tc("saveChanges"))}
			</HeaderPrimaryButton>
		</>
	);
}
