/**
 * The English side of the bilingual booking contract. Same format and placeholders as the Arabic
 * template (settings/contract-template.ts), with the same sections in the same order, so each
 * Arabic clause sits next to its English translation. The Arabic text prevails.
 */
export const CONTRACT_TEMPLATE_EN = `# Al Jood Rest House — Booking Contract

Contract no.: {{reference}}
Issue date: {{issueDate}}

This contract is made between:
1. The First Party (Lessor): Al Jood Rest House, Al Aziziyah, Al Khobar, Kingdom of Saudi Arabia.
2. The Second Party (Tenant): {{guestName}}, ID/Iqama no.: {{guestIdNumber}}, mobile/WhatsApp: {{guestPhone}}.

Both parties, having full legal capacity, agree to the following terms.

## Clause 1: Booking details
The First Party rents to the Second Party the following, for leisure use:
{{bookingDetails}}

## Clause 2: Payment and confirmation
1. The booking amount and the security deposit are paid by bank transfer to the First Party's account.
{{bankDetails}}
2. The booking is confirmed only once the First Party has verified that the money has actually arrived in its account. A photo of the transfer receipt alone does not confirm the booking.
3. If the amount does not arrive within {{paymentDeadline}} of the payment request, the First Party may cancel the request and release the date to others.
4. After confirmation, the First Party sends the Tenant a private link for the booking with the arrival instructions, the entry code and the Wi-Fi details.
5. If the booking is made through the Gathern platform, payment, platform fees and refunds follow the platform's terms; all other terms of this contract remain in force.

Security deposit: together with the booking amount, the Tenant pays a security deposit of {{deposit}} against damage. It is returned after departure and inspection of the rest house, less the value of any damage.

## Clause 3: Check-in, check-out and use
1. Check-in starts at {{checkIn}}; check-out is no later than {{checkOut}} on the following day.
2. The Tenant's right is limited to what is booked in Clause 1. In a partial booking, the Tenant may not use the parts that are not booked, which other guests may use at the same time.
3. Staying after check-out time requires the First Party's prior approval.
4. The Tenant may not sublet the rest house or transfer the booking to others without the First Party's approval.
5. The Tenant is responsible for their guests and for their compliance with this contract.

## Clause 4: Tenant obligations and house rules
The Tenant and their guests shall follow these rules:
{{houseRules}}

## Clause 5: Damage and liability
1. The Tenant bears the value of any damage caused by their or their guests' use of the rest house, its facilities and equipment, deducted from the security deposit. If the damage exceeds the deposit, the Tenant pays the difference.
2. The Tenant informs the First Party immediately of any damage or fault noticed during the stay.
3. The Tenant is responsible for the safety of their guests and for supervising children in the play areas and the court.
4. The First Party is not responsible for personal belongings left at the rest house.
5. If the rest house cannot be used for a reason attributable to the First Party, the amount paid is refunded in full or the booking is moved to another date by agreement of both parties.

## Clause 6: Cancellation and refunds
{{cancellationPolicy}}

## Clause 7: General provisions and acceptance
1. This contract is governed by the laws in force in the Kingdom of Saudi Arabia. In case of any difference between the Arabic and English texts, the Arabic text prevails.
2. This contract is sent to the Tenant by WhatsApp. Transferring the deposit or the booking amount constitutes the Tenant's acceptance of all its terms, without the need for a signature.
3. Any change to the booking (date, facilities or amount) is made by agreement of both parties, and an updated contract is issued.
`;
