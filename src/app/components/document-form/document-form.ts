import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  OnDestroy,
  OnInit,
  Output,
  inject,
} from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
} from '@angular/forms';
import { Subscription } from 'rxjs';
import { DocumentDefinition, DocumentFormValue, PartyDetails } from '../../models/document';
import {
  createEmptyDocumentValue,
  createSampleDocumentValue,
} from '../../utils/document-builder';

export function trimmedRequired(control: AbstractControl): ValidationErrors | null {
  const value = control.value;
  if (typeof value !== 'string' || value.trim().length === 0) {
    return { required: true };
  }
  return null;
}

/** Builds the reactive form for a generic (non-NDA) document definition. */
export function createDocumentForm(
  fb: FormBuilder,
  definition: DocumentDefinition,
  initial?: Partial<DocumentFormValue>,
): FormGroup {
  const defaults = createEmptyDocumentValue(definition);

  const fieldControls: Record<string, unknown[]> = {};
  for (const field of definition.sections.flatMap((section) => section.fields)) {
    const value = initial?.fields?.[field.key] ?? defaults.fields[field.key] ?? '';
    fieldControls[field.key] = [value, field.required ? [trimmedRequired] : []];
  }

  const partyControls: Record<string, unknown> = {};
  for (const party of definition.parties) {
    const defaultsForParty = defaults.parties[party.key];
    const initialParty = initial?.parties?.[party.key];
    partyControls[party.key] = fb.nonNullable.group({
      signature: [initialParty?.signature ?? defaultsForParty.signature],
      printName: [initialParty?.printName ?? defaultsForParty.printName, trimmedRequired],
      title: [initialParty?.title ?? defaultsForParty.title],
      company: [initialParty?.company ?? defaultsForParty.company, trimmedRequired],
      noticeAddress: [
        initialParty?.noticeAddress ?? defaultsForParty.noticeAddress,
        trimmedRequired,
      ],
      date: [initialParty?.date ?? defaultsForParty.date],
    });
  }

  return fb.nonNullable.group({
    fields: fb.nonNullable.group(fieldControls as Record<string, never>),
    parties: fb.nonNullable.group(partyControls as Record<string, never>),
  });
}

@Component({
  selector: 'app-document-form',
  imports: [ReactiveFormsModule],
  templateUrl: './document-form.html',
  styleUrl: '../nda-form/nda-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DocumentForm implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private subscriptions = new Subscription();

  @Input({ required: true }) definition!: DocumentDefinition;

  @Output() valueChange = new EventEmitter<DocumentFormValue>();
  @Output() validityChange = new EventEmitter<boolean>();

  form!: FormGroup;

  ngOnInit(): void {
    this.buildForm();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  get fields(): DocumentDefinition['sections'][number]['fields'] {
    return this.definition.sections.flatMap((section) => section.fields);
  }

  get sections(): DocumentDefinition['sections'] {
    return this.definition.sections;
  }

  get value(): DocumentFormValue {
    const raw = this.form.getRawValue() as DocumentFormValue;
    const parties: Record<string, PartyDetails> = {};
    for (const party of this.definition.parties) {
      const value = raw.parties?.[party.key];
      parties[party.key] = {
        signature: value?.signature ?? '',
        printName: value?.printName ?? '',
        title: value?.title ?? '',
        company: value?.company ?? '',
        noticeAddress: value?.noticeAddress ?? '',
        date: value?.date ?? '',
      };
    }
    return {
      fields: { ...(raw.fields ?? {}) },
      parties,
    };
  }

  loadSample(): void {
    this.form.setValue(createSampleDocumentValue(this.definition));
    this.form.markAllAsTouched();
  }

  reset(): void {
    this.form.reset(createEmptyDocumentValue(this.definition));
    this.form.markAsPristine();
    this.form.markAsUntouched();
    this.emit();
  }

  isInvalid(path: string): boolean {
    const control = this.form.get(path);
    return !!control && control.invalid && (control.touched || control.dirty);
  }

  private buildForm(): void {
    this.form = createDocumentForm(this.fb, this.definition);

    this.subscriptions.add(this.form.valueChanges.subscribe(() => this.emit()));
    this.subscriptions.add(this.form.statusChanges.subscribe(() => this.emitValidity()));
    // Emit the initial state once parent output bindings are attached.
    this.emit();
  }

  private emit(): void {
    this.valueChange.emit(this.value);
    this.emitValidity();
  }

  private emitValidity(): void {
    this.validityChange.emit(this.form.valid);
  }
}
