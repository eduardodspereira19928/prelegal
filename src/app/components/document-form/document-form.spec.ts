import { ComponentFixture, TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { getDocumentDefinition } from '../../models/document-catalog';
import { DocumentForm } from './document-form';

describe('DocumentForm', () => {
  let fixture: ComponentFixture<DocumentForm>;
  let component: DocumentForm;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [DocumentForm] }).compileComponents();
    fixture = TestBed.createComponent(DocumentForm);
    component = fixture.componentInstance;
    component.definition = getDocumentDefinition('cloud-service-agreement')!;
    fixture.detectChanges();
  });

  it('renders a field for every definition field and both parties', () => {
    const fields = component.definition.sections.flatMap((section) => section.fields);
    const labels = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('label'),
    ).map((label) => label.textContent?.trim());

    for (const field of fields) {
      expect(labels).toContain(field.label);
    }

    const legends = Array.from((fixture.nativeElement as HTMLElement).querySelectorAll('legend')).map(
      (legend) => legend.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    );
    for (const party of component.definition.parties) {
      expect(legends.some((legend) => legend.endsWith(party.label))).toBe(true);
    }
  });

  it('is invalid until required fields and party details are provided, then valid with sample data', () => {
    expect(component.form.valid).toBe(false);
    expect(component.isInvalid('fields.subscriptionPeriod')).toBe(false);

    component.loadSample();
    fixture.detectChanges();
    expect(component.form.valid).toBe(true);
    expect(component.value.fields['governingLaw']).toBe('Delaware');
    expect(component.value.parties['provider'].company).toBe('Acme Corp');
  });

  it('clears back to an empty, invalid form', () => {
    component.loadSample();
    component.reset();
    fixture.detectChanges();

    expect(component.form.valid).toBe(false);
    expect(component.value.fields['subscriptionPeriod']).toBe('');
    expect(component.value.parties['customer'].company).toBe('');
  });

  it('builds the form for the provided definition', () => {
    expect(component.value.fields).toHaveProperty('subscriptionPeriod');
    expect(component.value.fields).not.toHaveProperty('trainingData');
  });
});
