import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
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
  Validators,
} from '@angular/forms';
import { Subscription } from 'rxjs';
import { NdaDetails, SAMPLE_NDA } from '../../models/nda';
import { todayIso } from '../../utils/nda-builder';

function trimmedRequired(control: AbstractControl): ValidationErrors | null {
  const value = control.value;
  if (typeof value !== 'string' || value.trim().length === 0) {
    return { required: true };
  }
  return null;
}

function positiveYear(control: AbstractControl): ValidationErrors | null {
  const value = Number(control.value);
  if (!Number.isFinite(value) || value < 1 || value > 100 || !Number.isInteger(value)) {
    return { year: true };
  }
  return null;
}

export function createNdaForm(fb: FormBuilder, details?: Partial<NdaDetails>): FormGroup {
  const partyGroup = (party?: Partial<NdaDetails['party1']>) =>
    fb.nonNullable.group({
      signature: [party?.signature ?? ''],
      printName: [party?.printName ?? '', trimmedRequired],
      title: [party?.title ?? ''],
      company: [party?.company ?? '', trimmedRequired],
      noticeAddress: [party?.noticeAddress ?? '', trimmedRequired],
      date: [party?.date ?? todayIso()],
    });

  return fb.nonNullable.group({
    purpose: [details?.purpose ?? '', [trimmedRequired, Validators.minLength(10)]],
    effectiveDate: [details?.effectiveDate ?? todayIso(), trimmedRequired],
    mndaTermType: [details?.mndaTermType ?? 'expires'],
    mndaTermYears: [details?.mndaTermYears ?? 1, positiveYear],
    confidentialityTermType: [details?.confidentialityTermType ?? 'years'],
    confidentialityYears: [details?.confidentialityYears ?? 1, positiveYear],
    governingLaw: [details?.governingLaw ?? '', trimmedRequired],
    jurisdiction: [details?.jurisdiction ?? '', trimmedRequired],
    modifications: [details?.modifications ?? 'None'],
    party1: partyGroup(details?.party1),
    party2: partyGroup(details?.party2),
  });
}

@Component({
  selector: 'app-nda-form',
  imports: [ReactiveFormsModule],
  templateUrl: './nda-form.html',
  styleUrl: './nda-form.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NdaForm implements OnInit, OnDestroy {
  private readonly fb = inject(FormBuilder);
  private readonly subscriptions = new Subscription();

  readonly form = createNdaForm(this.fb);

  @Output() detailsChange = new EventEmitter<NdaDetails>();
  @Output() validityChange = new EventEmitter<boolean>();

  ngOnInit(): void {
    this.subscriptions.add(
      this.form.valueChanges.subscribe(() => this.emit()),
    );
    this.subscriptions.add(
      this.form.statusChanges.subscribe(() => this.emitValidity()),
    );
    // Emit the initial state once parent output bindings are attached.
    this.emit();
    this.emitValidity();
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }

  get details(): NdaDetails {
    return this.form.getRawValue() as NdaDetails;
  }

  get mndaTermType(): string {
    return this.form.controls['mndaTermType'].value;
  }

  get confidentialityTermType(): string {
    return this.form.controls['confidentialityTermType'].value;
  }

  get mndaTermYearsInvalid(): boolean {
    return this.form.controls['mndaTermYears'].invalid;
  }

  get confidentialityYearsInvalid(): boolean {
    return this.form.controls['confidentialityYears'].invalid;
  }

  loadSample(): void {
    this.form.setValue({
      purpose: SAMPLE_NDA.purpose,
      effectiveDate: todayIso(),
      mndaTermType: SAMPLE_NDA.mndaTermType,
      mndaTermYears: SAMPLE_NDA.mndaTermYears,
      confidentialityTermType: SAMPLE_NDA.confidentialityTermType,
      confidentialityYears: SAMPLE_NDA.confidentialityYears,
      governingLaw: SAMPLE_NDA.governingLaw,
      jurisdiction: SAMPLE_NDA.jurisdiction,
      modifications: SAMPLE_NDA.modifications,
      party1: { ...SAMPLE_NDA.party1, date: todayIso() },
      party2: { ...SAMPLE_NDA.party2, date: todayIso() },
    });
    this.form.markAllAsTouched();
  }

  reset(): void {
    this.form.reset(createNdaForm(this.fb).getRawValue());
    this.form.markAsPristine();
    this.form.markAsUntouched();
    this.emit();
    this.emitValidity();
  }

  isInvalid(path: string): boolean {
    const control = this.form.get(path);
    return !!control && control.invalid && (control.touched || control.dirty);
  }

  private emit(): void {
    this.detailsChange.emit(this.details);
    this.emitValidity();
  }

  private emitValidity(): void {
    this.validityChange.emit(this.form.valid);
  }
}
