/**
 * Mock 初始数据示例（供本地开发调试）
 * 字段说明见 services/rideService.js
 *
 * 注意：此文件仅含示意数据，不会在云开发环境下使用。
 *      实际数据走云数据库 rides 集合。
 */
const INITIAL_RIDES = [
  {
    id: "mock_ride_001",
    direction: "leave",
    role: "driver",
    from: "示例出发地",
    pickup_point: "示例上车点",
    to: "示例目的地",
    depart_at: "2099-01-01 12:00",
    seats_left: 3,
    price_note: "协商承担高速费",
    from_lat: 30.0,
    from_lng: 120.0,
    note: "示例备注",
    contact_type: "phone",
    contact_value: "10000000000",
    openid: "mock_openid_demo",
    status: "active",
    trip_status: "open",
    cancel_reason: "",
    created_at: 0
  },
  {
    id: "mock_ride_002",
    direction: "return",
    role: "passenger",
    from: "另一示例出发地",
    pickup_point: "另一上车点",
    to: "另一示例目的地",
    depart_at: "2099-01-02 09:00",
    seats_left: 1,
    price_note: "",
    from_lat: 31.0,
    from_lng: 121.0,
    note: "",
    contact_type: "wechat",
    contact_value: "example_wx_id",
    openid: "mock_openid_other",
    status: "active",
    trip_status: "open",
    cancel_reason: "",
    created_at: 0
  }
];

module.exports = {
  INITIAL_RIDES
};
